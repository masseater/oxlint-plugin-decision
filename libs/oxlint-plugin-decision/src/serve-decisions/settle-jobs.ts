import { reasonOf } from "@r_masseater/quinvaro";
import { Array as Arr, Cause, Effect, Option, Record as Rec, Result, pipe } from "effect";

import { fits, nowMs } from "#/decision/index.ts";
import type {
  Job,
  JobsMessage,
  KeyedAsk,
  NoAnswer,
  Settled,
  Wire,
  WorkerReply,
} from "#/decision/index.ts";
import { answerOf, isRefusal } from "#/read-answer.ts";

import { AnswerStore } from "./answer-store.ts";
import { NO_TIME, TIMED_OUT, askProvider, remainingMs } from "./ask-provider.ts";
import type { Errand, Services } from "./ask-provider.ts";
import { keysOf } from "./claims.ts";
import type { SavedAnswers } from "./claims.ts";
import type { SendFailure } from "./send-failure.ts";
import type { DecisionResponse } from "./system-one.ts";
import type { Transport } from "./transport.ts";

/** @hime5 oxlint-plugin-decision.settle-jobs.look-again-every */
const LOOK_AGAIN_EVERY = "50 millis";

/** @hime5 oxlint-plugin-decision.settle-jobs.halves */
const HALVES = 2;

/** @hime5 oxlint-plugin-decision.settle-jobs.one-ask */
const ONE_ASK = 1;

/** @hime5 oxlint-plugin-decision.settle-jobs.settled-by-key */
type SettledByKey = Readonly<Record<string, Settled>>;

/** @hime5 oxlint-plugin-decision.settle-jobs.task */
interface Task extends Omit<Errand, "keep" | "request"> {
  readonly model: string;
  readonly holdMs: number;
}

/** @hime5 oxlint-plugin-decision.serve-decisions.settle-jobs.settling */
type Settling = Effect.Effect<SettledByKey, never, Services>;

/** @hime5 oxlint-plugin-decision.serve-decisions.settle-jobs.settle */
type Settle = (asks: readonly KeyedAsk[]) => Settling;

const failedAll = (
  asks: readonly KeyedAsk[],
  { reason, late = false }: Pick<NoAnswer, "reason"> & Partial<Pick<NoAnswer, "late">>,
): SettledByKey =>
  Rec.fromEntries(
    pipe(
      asks,
      Arr.map(({ key }): readonly [string, Settled] => [key, { ok: false, reason, late }]),
    ),
  );

const answeredAll = (answers: SavedAnswers): SettledByKey =>
  pipe(
    answers,
    Rec.map(({ model, answer }): Settled => ({ ok: true, answer, model, cached: true })),
  );

const merged = (parts: readonly SettledByKey[]): SettledByKey =>
  Rec.fromEntries(pipe(parts, Arr.flatMap(Rec.toEntries)));

const together = <Item>(items: readonly Item[], settle: (item: Item) => Settling): Settling =>
  Effect.map(Effect.forEach(items, settle, { concurrency: "unbounded" }), merged);

const readOne =
  ({ model, answers }: DecisionResponse) =>
  ([id, ask]: readonly [string, KeyedAsk]): readonly [string, Settled] => {
    const value = answers[id];
    if (isRefusal(value)) {
      return [ask.key, { ok: false, reason: `${model} refused to answer`, late: false }];
    }
    return answerOf(value).pipe(
      Option.filter((answer) => fits(ask, answer)),
      Option.match({
        onNone: (): Settled => ({
          ok: false,
          reason: `${model} gave no valid answer`,
          late: false,
        }),
        onSome: (answer): Settled => ({ ok: true, answer, model, cached: false }),
      }),
      (settled) => [ask.key, settled],
    );
  };

const settledBy = ({ asked }: Wire<KeyedAsk>, response: DecisionResponse): SettledByKey => {
  const read = readOne(response);
  return Rec.fromEntries(pipe(Rec.toEntries(asked), Arr.map(read)));
};

const settledWith =
  (wire: Wire<KeyedAsk>) =>
  (response: DecisionResponse): Settling =>
    Effect.succeed(settledBy(wire, response));

const answersIn = (settled: SettledByKey): SavedAnswers =>
  pipe(
    settled,
    Rec.filterMap((one) => {
      if (one.ok) {
        return Result.succeed({ model: one.model, answer: one.answer });
      }
      return Result.failVoid;
    }),
  );

const keepIn =
  ({ cwd }: Task, wire: Wire<KeyedAsk>): Errand["keep"] =>
  (response) =>
    Effect.gen(function* keep() {
      const store = yield* AnswerStore;
      const settled = settledBy(wire, response);
      yield* store.save({ cwd, answers: answersIn(settled), done: Rec.keys(settled) });
    });

const giveUp =
  ({ cwd }: Task, asks: readonly KeyedAsk[], askAgain: Settle) =>
  ({ kind, reason }: SendFailure): Settling => {
    if (kind === "too-long" && asks.length > ONE_ASK) {
      return together(Arr.chunksOf(asks, Math.ceil(asks.length / HALVES)), askAgain);
    }
    return Effect.gen(function* giveBack() {
      const store = yield* AnswerStore;
      yield* store.save({ cwd, answers: {}, done: keysOf(asks) });
      return failedAll(asks, { reason, late: kind === "late" });
    });
  };

const askAll = (task: Task, asks: readonly KeyedAsk[]): Settling => {
  const askAgain: Settle = (some) => askAll(task, some);
  const askWire = (wire: Wire<KeyedAsk>): Settling => {
    const asked = Rec.values(wire.asked);
    return askProvider({ ...task, request: wire.request, keep: keepIn(task, wire) }).pipe(
      Effect.matchEffect({
        onSuccess: settledWith(wire),
        onFailure: giveUp(task, asked, askAgain),
      }),
    );
  };
  return together(task.transport.wires(task.model, asks), askWire);
};

const lookAgain = (task: Task, asks: readonly KeyedAsk[], settle: Settle): Settling => {
  if (!Arr.isReadonlyArrayNonEmpty(asks)) {
    return Effect.succeed({});
  }
  if (remainingMs(task.deadline) === NO_TIME) {
    return Effect.succeed(failedAll(asks, { reason: TIMED_OUT, late: true }));
  }
  return Effect.andThen(Effect.sleep(LOOK_AGAIN_EVERY), settle(asks));
};

const settleAll = (task: Task, asks: readonly KeyedAsk[]): Settling =>
  Effect.gen(function* settle() {
    const store = yield* AnswerStore;
    const { saved, mine, others } = yield* store.claim({ ...task, asks });
    const parts = yield* Effect.all(
      [askAll(task, mine), lookAgain(task, others, (some) => settleAll(task, some))],
      { concurrency: "unbounded" },
    );
    return merged([answeredAll(saved), ...parts]);
  });

type Limits = Pick<Task, "cwd" | "deadline" | "holdMs">;

const broken =
  (asks: readonly KeyedAsk[]) =>
  (cause: Cause.Cause<never>): Settling =>
    Effect.succeed(failedAll(asks, { reason: cause.pipe(Cause.squash, reasonOf) }));

const settleJob =
  (transports: Readonly<Record<string, Transport>>, limits: Limits) =>
  ({ provider, endpoint, model, asks }: Job): Settling =>
    Option.match(Rec.get(transports, provider), {
      onNone: () =>
        Effect.succeed(failedAll(asks, { reason: `the worker knows no provider ${provider}` })),
      onSome: (transport) =>
        settleAll({ ...limits, transport, endpoint, model }, asks).pipe(
          Effect.catchCause(broken(asks)),
        ),
    });

/** @internal */
export const settleJobs = (
  transports: Readonly<Record<string, Transport>>,
  { cwd, leftMs, holdMs, jobs }: JobsMessage,
): Effect.Effect<WorkerReply, never, Services> =>
  Effect.gen(function* settle() {
    const startedAt = nowMs();
    const store = yield* AnswerStore;
    const limits: Limits = { cwd, deadline: startedAt + leftMs, holdMs };
    const settled = yield* together(jobs, settleJob(transports, limits));
    const troubles = yield* store.troubles;
    return { settled, troubles, tookMs: nowMs() - startedAt };
  });
