import { reasonOf } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Boolean as Bool,
  Cause,
  Effect,
  Number as Num,
  Option,
  Order,
  Predicate,
  Record as Rec,
  Result,
  pipe,
} from "effect";

import { answerTo, isDueToCode, isTooLong } from "#/ask/index.ts";
import type { KeyedAsk, NoAnswer } from "#/ask/index.ts";
import { savedOnes, unanswered } from "#/call-worker/index.ts";
import type { JobsCall, SettledByKey, WorkerReply } from "#/call-worker/index.ts";
import { nowMs } from "#/now-ms.ts";
import { wiresFor } from "#/providers/index.ts";
import { AnswerStore } from "#/saved-answers/index.ts";
import type { SavedAnswers } from "#/saved-answers/index.ts";
import { Troubles } from "#/troubles.ts";

import { askProvider } from "./ask-provider.ts";
import type { DecisionResponse, RequestToSend, Services } from "./ask-provider.ts";

/** @hime5 oxlint-plugin-decision.settle-jobs.look-again-every */
const LOOK_AGAIN_EVERY = "50 millis";

/** @hime5 oxlint-plugin-decision.settle-jobs.look-meanwhile-every */
const LOOK_MEANWHILE_EVERY = "1 second";

/** @hime5 oxlint-plugin-decision.settle-jobs.halves */
const HALVES = 2;

/** @hime5 oxlint-plugin-decision.settle-jobs.share-of-timeout */
const SHARE_OF_TIMEOUT = 0.5;

/** @hime5 oxlint-plugin-decision.settle-jobs.single-ask */
const SINGLE_ASK = 1;

type Job = JobsCall["jobs"][number];

type Settled = SettledByKey[string];

/** @hime5 oxlint-plugin-decision.settle-jobs.asked-by-id */
type AskedById = Readonly<Record<string, KeyedAsk>>;

/** @hime5 oxlint-plugin-decision.settle-jobs.model-asking */
interface ModelAsking extends Omit<RequestToSend, "bytes" | "keep" | "request"> {
  readonly holdMs: number;
}

/** @hime5 oxlint-plugin-decision.settle-jobs.settling */
type Settling = Effect.Effect<SettledByKey, never, Services>;

/** @hime5 oxlint-plugin-decision.settle-jobs.settle */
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
      Result.match(answerTo(ask, answers[id]), {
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

const keepIn = ({ cwd }: ModelAsking, asked: AskedById): RequestToSend["keep"] =>
  Effect.fn(function* keep(response) {
    const store = yield* AnswerStore;
    const settled = settledBy(asked, response);
    yield* store.save({ cwd, answers: answersIn(settled), done: Rec.keys(settled) });
  });

const isRefusedForItsCode = (settled: Settled): boolean =>
  settled.kind !== "answered" && isDueToCode(settled);

const haveOne = (
  asks: readonly KeyedAsk[],
  textOf: (ask: KeyedAsk) => string | undefined,
): boolean => pipe(asks, Arr.map(textOf), Arr.dedupe).length === SINGLE_ASK;

const failForSharedText = (asks: readonly KeyedAsk[], noAnswer: NoAnswer): boolean => {
  if (!haveOne(asks, ({ context }) => context)) {
    return false;
  }
  return (
    pipe(
      asks,
      Arr.some(({ context }) => Predicate.isNotUndefined(context)),
    ) ||
    (isTooLong(noAnswer) && haveOne(asks, ({ snippet }) => snippet))
  );
};

const inHalves = (asks: readonly KeyedAsk[], askAgain: Settle): Settling =>
  together(Arr.chunksOf(asks, Math.ceil(asks.length / HALVES)), askAgain);

const giveBack = Effect.fnUntraced(function* giveBack(
  { cwd }: ModelAsking,
  asks: readonly KeyedAsk[],
  noAnswer: NoAnswer,
) {
  const store = yield* AnswerStore;
  const settled = unanswered(asks, noAnswer);
  yield* store.save({ cwd, answers: {}, done: Rec.keys(settled) });
  return settled;
});

const bytesOf =
  (asking: ModelAsking) =>
  (ask: KeyedAsk): number =>
    pipe(
      wiresFor(asking, [ask]),
      Arr.map(({ bytes }) => bytes),
      Num.sumAll,
    );

const splitOrGiveBack =
  (asking: ModelAsking, asks: readonly KeyedAsk[], askAgain: Settle) =>
  (noAnswer: NoAnswer): Settling => {
    if (!isDueToCode(noAnswer) || asks.length === SINGLE_ASK) {
      return giveBack(asking, asks, noAnswer);
    }
    if (!failForSharedText(asks, noAnswer)) {
      return inHalves(asks, askAgain);
    }
    const smallestFirst = pipe(asks, Arr.sortWith(bytesOf(asking), Order.Number));
    const [smallest, others] = pipe(smallestFirst, Arr.splitAt(SINGLE_ASK));
    return askAgain(smallest).pipe(
      Effect.flatMap((tried) => {
        const rest = Bool.match(pipe(Rec.values(tried), Arr.some(isRefusedForItsCode)), {
          onTrue: () => giveBack(asking, others, noAnswer),
          onFalse: () => inHalves(others, askAgain),
        });
        return rest.pipe(Effect.map((settled) => merged([tried, settled])));
      }),
    );
  };

const askAll = (asking: ModelAsking, asks: readonly KeyedAsk[]): Settling => {
  const askAgain: Settle = (some) => askAll(asking, some);
  return together(wiresFor(asking, asks), ({ request, asked, bytes, fits }) => {
    if (!fits) {
      const cause = { kind: "exceeds-window" } as const;
      return giveBack(asking, Rec.values(asked), { kind: "failed", cause });
    }
    const toSend = { ...asking, request, bytes, keep: keepIn(asking, asked) };
    return Effect.matchEffect(askProvider(toSend), {
      onSuccess: (response) => Effect.succeed(settledBy(asked, response)),
      onFailure: splitOrGiveBack(asking, Rec.values(asked), askAgain),
    });
  });
};

const lookAgain = (asking: ModelAsking, asks: readonly KeyedAsk[], settle: Settle): Settling => {
  if (Arr.isReadonlyArrayEmpty(asks)) {
    return Effect.succeed({});
  }
  if (nowMs() >= asking.deadline) {
    return Effect.succeed(unanswered(asks, { kind: "late", cause: { kind: "timeout" } }));
  }
  return Effect.andThen(Effect.sleep(LOOK_AGAIN_EVERY), settle(asks));
};

const isOpenIn =
  (settled: SettledByKey) =>
  ({ key }: KeyedAsk): boolean =>
    !Option.exists(Rec.get(settled, key), ({ kind }) => kind === "answered");

const withSaved = Effect.fn(function* withSaved(
  { cwd }: ModelAsking,
  asks: readonly KeyedAsk[],
  settled: SettledByKey,
) {
  const store = yield* AnswerStore;
  const open = pipe(asks, Arr.filter(isOpenIn(settled)));
  const saved = yield* store.look({ cwd, asks: open });
  return merged([settled, savedOnes(saved)]);
});

const onceAllSaved = Effect.fn(function* onceAllSaved(
  asking: ModelAsking,
  asks: readonly KeyedAsk[],
  settled: SettledByKey,
): Effect.fn.Return<SettledByKey, never, Services> {
  yield* Effect.sleep(LOOK_MEANWHILE_EVERY);
  const known = yield* withSaved(asking, asks, settled);
  if (pipe(asks, Arr.some(isOpenIn(known)))) {
    return yield* onceAllSaved(asking, asks, known);
  }
  return known;
});

const askOrLook = (asking: ModelAsking, asks: readonly KeyedAsk[]): Settling =>
  Effect.raceFirst(askAll(asking, asks), onceAllSaved(asking, asks, {})).pipe(
    Effect.flatMap((settled) => withSaved(asking, asks, settled)),
  );

const settleAll = (asking: ModelAsking, asks: readonly KeyedAsk[]): Settling =>
  AnswerStore.pipe(
    Effect.flatMap((store) => store.claim({ ...asking, asks })),
    Effect.flatMap(({ saved, mine, others }) => {
      const askRest: Settle = (some) => settleAll(asking, some);
      const settling = [askOrLook(asking, mine), lookAgain(asking, others, askRest)];
      return Effect.all(settling, { concurrency: "unbounded" }).pipe(
        Effect.map((parts) => merged([savedOnes(saved), ...parts])),
      );
    }),
  );

const crashed =
  (asks: readonly KeyedAsk[]) =>
  (cause: Cause.Cause<never>): SettledByKey =>
    unanswered(asks, {
      kind: "failed",
      cause: { kind: "crash", message: cause.pipe(Cause.squash, reasonOf) },
    });

const settleJob =
  (limits: Pick<ModelAsking, "cwd" | "deadline" | "holdMs">) =>
  ({ asks, ...destination }: Job): Settling =>
    settleAll({ ...limits, ...destination }, asks).pipe(
      Effect.catchCause((cause) => cause.pipe(crashed(asks), Effect.succeed)),
    );

/** @internal */
export const settleJobs: (call: JobsCall) => Effect.Effect<WorkerReply, never, Services> =
  Effect.fn(function* settleJobs({ cwd, leftMs, timeoutMs, jobs }) {
    const startedAt = nowMs();
    const settled = yield* together(
      jobs,
      settleJob({ cwd, deadline: startedAt + leftMs, holdMs: timeoutMs * SHARE_OF_TIMEOUT }),
    );
    const { take } = yield* Troubles;
    const troubles = yield* take;
    return { settled, troubles, tookMs: nowMs() - startedAt };
  });
