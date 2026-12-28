import { once } from "@r_masseater/quinvaro";
import { Effect, Function as Fn, MutableRef, Option, Predicate } from "effect";
import { startWorkerThread } from "synckit";

import type { NoAnswer } from "#/ask/index.ts";
import { warnOfTroubles } from "#/notices.ts";
import { nowMs } from "#/now-ms.ts";
import { runOrElse } from "#/run-or-else.ts";
import { workerFile } from "#/worker-file.ts";

import type { WorkerCall, WorkerReply } from "./worker-calls.ts";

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

const closeWorkers = (): void => {
  for (const worker of workers.values()) {
    if (worker.kind === "answered") {
      const closing = Effect.sync(() => worker.call({ kind: "close" }).troubles);
      warnOfTroubles(closing.pipe(runOrElse((): readonly string[] => [])));
    }
  }
};

/** @hime5 oxlint-plugin-decision.workers.close-at-exit */
const closeAtExit = once(() => globalThis.process.once("exit", closeWorkers));

const forgetOnceDead = (backstopMs: number, call: Running["call"]): void => {
  globalThis.process.once("worker", (worker) => {
    worker.on("error", Fn.constVoid);
    worker.once("exit", () => {
      const known = workers.get(backstopMs);
      if (Predicate.isNotUndefined(known) && known.kind !== "resting" && known.call === call) {
        workers.delete(backstopMs);
      }
    });
  });
};

const startWorker = (backstopMs: number): Running => {
  closeAtExit();
  const started = MutableRef.make(Option.none<Running["call"]>());
  globalThis.process.nextTick(() => {
    const call = MutableRef.get(started);
    if (Option.isSome(call)) {
      forgetOnceDead(backstopMs, call.value);
    }
  });
  const call = startWorkerThread<(message: WorkerCall) => WorkerReply>(workerFile(), {
    timeout: backstopMs,
  });
  MutableRef.set(started, Option.some(call));
  return { kind: "started", call };
};

export const workerWith = (backstopMs: number): Resting | Running => {
  const known = workers.getOrInsertComputed(backstopMs, () => startWorker(backstopMs));
  if (known.kind !== "resting" || nowMs() < known.until) {
    return known;
  }
  const restarted = startWorker(backstopMs);
  workers.set(backstopMs, restarted);
  return restarted;
};

export const keepWorker = (backstopMs: number, { call }: Running): void => {
  workers.set(backstopMs, { kind: "answered", call });
};

export const forgetWorker = (backstopMs: number): void => {
  workers.delete(backstopMs);
};

const hasAnswered = (backstopMs: number): boolean =>
  Option.exists(Option.fromUndefinedOr(workers.get(backstopMs)), ({ kind }) => kind === "answered");

export const retireWorker = (backstopMs: number, cause: NoAnswer["cause"]): void => {
  if (hasAnswered(backstopMs)) {
    forgetWorker(backstopMs);
  } else {
    workers.set(backstopMs, { kind: "resting", cause, until: nowMs() + REST_MS });
  }
};
