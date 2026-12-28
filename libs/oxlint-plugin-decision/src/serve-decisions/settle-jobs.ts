import { reasonOf } from "@r_masseater/quinvaro";
import { Array as Arr, Cause, Effect, Record as Rec, Result, pipe } from "effect";

import { answerTo } from "#/ask/index.ts";
import { savedOnes, unanswered } from "#/call-worker/index.ts";
import type { callWorker } from "#/call-worker/index.ts";
import { nowMs } from "#/now-ms.ts";
import { providerNamed } from "#/providers/index.ts";
import { AnswerStore } from "#/saved-answers/index.ts";

import { askProvider } from "./ask-provider.ts";
import type { DecisionResponse, Errand, NoAnswer, Services } from "./ask-provider.ts";

/** @hime5 oxlint-plugin-decision.settle-jobs.look-again-every */
const LOOK_AGAIN_EVERY = "50 millis";

/** @hime5 oxlint-plugin-decision.settle-jobs.halves */
const HALVES = 2;

type JobsCall = Parameters<typeof callWorker>[0];

type Job = JobsCall["jobs"][number];

type KeyedAsk = Job["asks"][number];

type WorkerReply = ReturnType<typeof callWorker>;

type SettledByKey = WorkerReply["settled"];

type Settled = SettledByKey[string];

type SavedAnswers = Parameters<typeof savedOnes>[0];

/** @hime5 oxlint-plugin-decision.settle-jobs.asked-by-id */
type AskedById = Readonly<Record<string, KeyedAsk>>;

/** @hime5 oxlint-plugin-decision.settle-jobs.task */
interface Task extends Omit<Errand, "keep" | "request"> {
  readonly model: string;
  readonly holdMs: number;
}

/** @hime5 oxlint-plugin-decision.serve-decisions.settle-jobs.settling */
type Settling = Effect.Effect<SettledByKey, never, Services>;

/** @hime5 oxlint-plugin-decision.serve-decisions.settle-jobs.settle */
type Settle = (asks: readonly KeyedAsk[]) => Settling;

const merged = (parts: readonly SettledByKey[]): SettledByKey =>
  Rec.fromEntries(pipe(parts, Arr.flatMap(Rec.toEntries)));

const together = <Item>(items: readonly Item[], settle: (item: Item) => Settling): Settling =>
  Effect.map(Effect.forEach(items, settle, { concurrency: "unbounded" }), merged);

const settledBy = (asked: AskedById, { model, answers }: DecisionResponse): SettledByKey =>
  pipe(
    Rec.toEntries(asked),
    Arr.map(([id, ask]): readonly [string, Settled] => [
      ask.key,
      Result.match(answerTo(ask, { model, value: answers[id] }), {
        onFailure: (cause): Settled => ({ kind: "failed", cause }),
        onSuccess: (answer): Settled => ({ kind: "answered", model, answer, cached: false }),
      }),
    ]),
    Rec.fromEntries,
  );

const answersIn = (settled: SettledByKey): SavedAnswers =>
  pipe(
    settled,
    Rec.filterMap((one) => {
      if (one.kind === "answered") {
        return Result.succeed({ model: one.model, answer: one.answer });
      }
      return Result.failVoid;
    }),
  );

const keepIn =
  ({ cwd }: Task, asked: AskedById): Errand["keep"] =>
  (response) =>
    Effect.gen(function* keep() {
      const store = yield* AnswerStore;
      const settled = settledBy(asked, response);
      yield* store.save({ cwd, answers: answersIn(settled), done: Rec.keys(settled) });
    });

const isTooLong = ({ kind, cause }: NoAnswer): boolean =>
  kind === "failed" && cause.kind === "too-long";

const giveUp =
  ({ cwd }: Task, asks: readonly KeyedAsk[], askAgain: Settle) =>
  (noAnswer: NoAnswer): Settling => {
    const [, ...others] = asks;
    if (isTooLong(noAnswer) && Arr.isReadonlyArrayNonEmpty(others)) {
      return together(Arr.chunksOf(asks, Math.ceil(asks.length / HALVES)), askAgain);
    }
    return Effect.gen(function* giveBack() {
      const store = yield* AnswerStore;
      const settled = unanswered(asks, noAnswer);
      yield* store.save({ cwd, answers: {}, done: Rec.keys(settled) });
      return settled;
    });
  };

const askAll = (task: Task, asks: readonly KeyedAsk[]): Settling => {
  const askAgain: Settle = (some) => askAll(task, some);
  const wires = providerNamed(task.provider).wires(task.model, asks);
  return together(wires, ({ request, asked }) => {
    const errand = { ...task, request, keep: keepIn(task, asked) };
    return Effect.matchEffect(askProvider(errand), {
      onSuccess: (response) => Effect.succeed(settledBy(asked, response)),
      onFailure: giveUp(task, Rec.values(asked), askAgain),
    });
  });
};

const lookAgain = (task: Task, asks: readonly KeyedAsk[], settle: Settle): Settling => {
  if (Arr.isReadonlyArrayEmpty(asks)) {
    return Effect.succeed({});
  }
  if (nowMs() >= task.deadline) {
    return Effect.succeed(unanswered(asks, { kind: "late", cause: { kind: "timeout" } }));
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
    return merged([savedOnes(saved), ...parts]);
  });

const crashed =
  (asks: readonly KeyedAsk[]) =>
  (cause: Cause.Cause<never>): SettledByKey =>
    unanswered(asks, {
      kind: "failed",
      cause: { kind: "crash", message: cause.pipe(Cause.squash, reasonOf) },
    });

const settleJob =
  (limits: Pick<Task, "cwd" | "deadline" | "holdMs">) =>
  ({ asks, ...asked }: Job): Settling =>
    settleAll({ ...limits, ...asked }, asks).pipe(
      Effect.catchCause((cause) => cause.pipe(crashed(asks), Effect.succeed)),
    );

/** @internal */
export const settleJobs = ({
  cwd,
  leftMs,
  timeoutMs,
  jobs,
}: JobsCall): Effect.Effect<WorkerReply, never, Services> =>
  Effect.gen(function* settle() {
    const startedAt = nowMs();
    const store = yield* AnswerStore;
    const settled = yield* together(
      jobs,
      settleJob({ cwd, deadline: startedAt + leftMs, holdMs: timeoutMs / HALVES }),
    );
    const troubles = yield* store.troubles;
    return { settled, troubles, tookMs: nowMs() - startedAt };
  });
