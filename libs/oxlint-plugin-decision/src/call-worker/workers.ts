import { once, reasonOf } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Context,
  Effect,
  Function as Fn,
  MutableRef,
  Option,
  Predicate,
  pipe,
} from "effect";
import { startWorkerThread } from "synckit";

import type { NoAnswer } from "#/ask/index.ts";
import { warnOfTroubles } from "#/notices.ts";
import { nowMs } from "#/now-ms.ts";

import type { WorkerCall, WorkerReply } from "./worker-calls.ts";
import { workerFile } from "./worker-file.ts";

/** @hime5 oxlint-plugin-decision.workers.rest-ms */
const REST_MS = 60_000;

/** @hime5 oxlint-plugin-decision.workers.running */
interface Running {
  readonly kind: "answered" | "started";
  readonly call: (message: WorkerCall) => WorkerReply;
}

/** @hime5 oxlint-plugin-decision.workers.resting */
interface Resting {
  readonly kind: "resting";
  readonly cause: NoAnswer["cause"];
  readonly until: number;
}

/** @hime5 oxlint-plugin-decision.workers.workers */
const workers = new Map<number, Resting | Running>();

const answeredCallOf = (worker: Resting | Running): Option.Option<Running["call"]> => {
  if (worker.kind === "answered") {
    return Option.some(worker.call);
  }
  return Option.none();
};

const closeWorker = (call: Running["call"]): Effect.Effect<void> =>
  Effect.try({ try: () => call({ kind: "close" }).troubles, catch: reasonOf }).pipe(
    Effect.tapError(Effect.logDebug),
    Effect.orElseSucceed((): readonly string[] => []),
    Effect.flatMap(warnOfTroubles),
  );

/** @hime5 oxlint-plugin-decision.call-worker.workers.close-workers */
const closeWorkers = Effect.suspend(() => {
  const calls = pipe([...workers.values()], Arr.map(answeredCallOf), Arr.getSomes);
  return Effect.forEach(calls, closeWorker, { concurrency: 1, discard: true });
});

const closeAtExit = once(() =>
  globalThis.process.once("exit", () => {
    Effect.runSyncWith(Context.empty())(closeWorkers);
  }),
);

const forgetOnceDead = (backstopMs: number, call: Running["call"]): Effect.Effect<void> =>
  Effect.sync(() => {
    globalThis.process.once("worker", (worker) => {
      worker.on("error", Fn.constVoid);
      worker.once("exit", () => {
        const known = workers.get(backstopMs);
        if (Predicate.isNotUndefined(known) && known.kind !== "resting" && known.call === call) {
          workers.delete(backstopMs);
        }
      });
    });
  });

const startWorker = (backstopMs: number): Effect.Effect<Running> =>
  Effect.sync(() => {
    closeAtExit();
    const started = MutableRef.make(Option.none<Running["call"]>());
    globalThis.process.nextTick(() => {
      const call = MutableRef.get(started);
      if (Option.isSome(call)) {
        Effect.runSyncWith(Context.empty())(forgetOnceDead(backstopMs, call.value));
      }
    });
    const call = startWorkerThread<(message: WorkerCall) => WorkerReply>(workerFile(), {
      timeout: backstopMs,
    });
    MutableRef.set(started, Option.some(call));
    return { kind: "started", call };
  });

export const workerWith = Effect.fn(function* workerWith(backstopMs: number) {
  const known = workers.get(backstopMs);
  if (Predicate.isNotUndefined(known) && (known.kind !== "resting" || nowMs() < known.until)) {
    return known;
  }
  const started = yield* startWorker(backstopMs);
  workers.set(backstopMs, started);
  return started;
});

export const keepWorker = (backstopMs: number, { call }: Running): Effect.Effect<void> =>
  Effect.sync(() => {
    workers.set(backstopMs, { kind: "answered", call });
  });

export const forgetWorker = (backstopMs: number): Effect.Effect<void> =>
  Effect.sync(() => {
    workers.delete(backstopMs);
  });

const hasAnswered = (backstopMs: number): boolean =>
  Option.exists(Option.fromUndefinedOr(workers.get(backstopMs)), ({ kind }) => kind === "answered");

export const retireWorker = (backstopMs: number, cause: NoAnswer["cause"]): Effect.Effect<void> =>
  Effect.suspend(() => {
    if (hasAnswered(backstopMs)) {
      return forgetWorker(backstopMs);
    }
    return Effect.sync(() => {
      workers.set(backstopMs, { kind: "resting", cause, until: nowMs() + REST_MS });
    });
  });
