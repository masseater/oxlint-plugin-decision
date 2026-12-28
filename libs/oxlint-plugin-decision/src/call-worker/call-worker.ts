import { once, reasonOf } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Function as Fn, MutableRef, Option, Predicate, pipe } from "effect";
import { startWorkerThread } from "synckit";

import type { NoAnswer } from "#/ask/index.ts";
import { nowMs } from "#/now-ms.ts";
import { runOrElse } from "#/run-or-else.ts";
import { workerFile } from "#/worker-file.ts";

import { posted } from "./posted-jobs.ts";
import type { JobsCall } from "./posted-jobs.ts";
import { unanswered } from "./settled.ts";
import type { WorkerCall, WorkerReply } from "./worker-calls.ts";

/** @hime5 oxlint-plugin-decision.call-worker.margin-ms */
const MARGIN_MS = 30_000;

/** @hime5 oxlint-plugin-decision.call-worker.rest-ms */
const REST_MS = 60_000;

/** @hime5 oxlint-plugin-decision.call-worker.synckit-timeout */
const SYNCKIT_TIMEOUT = "Internal error: Atomics.wait() failed: timed-out";

/** @hime5 oxlint-plugin-decision.call-worker.running */
interface Running {
  readonly kind: "answered" | "started";
  readonly call: (message: WorkerCall) => WorkerReply;
}

/** @hime5 oxlint-plugin-decision.call-worker.resting */
interface Resting {
  readonly kind: "resting";
  readonly cause: NoAnswer["cause"];
  readonly until: number;
}

/** @hime5 oxlint-plugin-decision.call-worker.workers */
const workers = new Map<number, Resting | Running>();

const closeWorkers = (): void => {
  for (const worker of workers.values()) {
    if (worker.kind === "answered") {
      const closing = Effect.sync(() => {
        worker.call({ kind: "close" });
      });
      runOrElse(Fn.constVoid)(closing);
    }
  }
};

/** @hime5 oxlint-plugin-decision.call-worker.close-at-exit */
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

const workerWith = (backstopMs: number): Resting | Running => {
  const known = workers.getOrInsertComputed(backstopMs, () => startWorker(backstopMs));
  if (known.kind !== "resting" || nowMs() < known.until) {
    return known;
  }
  const restarted = startWorker(backstopMs);
  workers.set(backstopMs, restarted);
  return restarted;
};

const settledWithout = ({ jobs, leftMs }: JobsCall, noAnswer: NoAnswer): WorkerReply => ({
  settled: unanswered(
    pipe(
      jobs,
      Arr.flatMap(({ asks }) => asks),
    ),
    noAnswer,
  ),
  troubles: [],
  tookMs: leftMs,
});

const hasAnswered = (backstopMs: number): boolean =>
  Option.exists(Option.fromUndefinedOr(workers.get(backstopMs)), ({ kind }) => kind === "answered");

const failureOf = (backstopMs: number, thrown: unknown): NoAnswer => {
  const message = reasonOf(thrown);
  if (message === SYNCKIT_TIMEOUT) {
    return { kind: "late", cause: { kind: "timeout" } };
  }
  const cause = { kind: "worker-failure", message } as const;
  if (hasAnswered(backstopMs)) {
    workers.delete(backstopMs);
  } else {
    workers.set(backstopMs, { kind: "resting", cause, until: nowMs() + REST_MS });
  }
  return { kind: "failed", cause };
};

export const callWorker = (call: JobsCall): WorkerReply => {
  const backstopMs = call.timeoutMs + MARGIN_MS;
  const settling = Effect.sync(() => {
    const worker = workerWith(backstopMs);
    if (worker.kind === "resting") {
      return settledWithout(call, { kind: "resting", cause: worker.cause });
    }
    const reply = worker.call(posted(call));
    workers.set(backstopMs, { ...worker, kind: "answered" });
    return reply;
  });
  return settling.pipe(runOrElse((thrown) => settledWithout(call, failureOf(backstopMs, thrown))));
};
