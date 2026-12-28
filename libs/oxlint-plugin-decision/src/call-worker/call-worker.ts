import { once, reasonOf } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Function as Fn, Option, pipe } from "effect";
import { startWorkerThread } from "synckit";

import type { noAnswerReason } from "#/ask/index.ts";
import { nowMs } from "#/now-ms.ts";
import { runOrElse } from "#/run-or-else.ts";
import { workerFile } from "#/worker-file.ts";

import { unanswered } from "./settled.ts";
import type { JobsCall, WorkerCall, WorkerReply } from "./worker-calls.ts";

/** @hime5 oxlint-plugin-decision.call-worker.margin-ms */
const MARGIN_MS = 30_000;

/** @hime5 oxlint-plugin-decision.call-worker.rest-ms */
const REST_MS = 60_000;

/** @hime5 oxlint-plugin-decision.call-worker.synckit-timeout */
const SYNCKIT_TIMEOUT = "Internal error: Atomics.wait() failed: timed-out";

type NoAnswer = Parameters<typeof noAnswerReason>[0];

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
      runOrElse(
        Effect.sync(() => {
          worker.call({ kind: "close" });
        }),
        Fn.constVoid,
      );
    }
  }
};

/** @hime5 oxlint-plugin-decision.call-worker.close-at-exit */
const closeAtExit = once(() => globalThis.process.once("exit", closeWorkers));

const startWorker = (backstopMs: number): Running => {
  closeAtExit();
  const call = startWorkerThread<(message: WorkerCall) => WorkerReply>(workerFile(), {
    timeout: backstopMs,
  });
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

const settledWithout = (
  { jobs, leftMs }: Omit<JobsCall, "kind">,
  noAnswer: NoAnswer,
): WorkerReply => ({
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

export const callWorker = (jobs: Omit<JobsCall, "kind">): WorkerReply => {
  const backstopMs = jobs.timeoutMs + MARGIN_MS;
  return runOrElse(
    Effect.sync(() => {
      const worker = workerWith(backstopMs);
      if (worker.kind === "resting") {
        return settledWithout(jobs, { kind: "resting", cause: worker.cause });
      }
      const reply = worker.call({ kind: "jobs", ...jobs });
      workers.set(backstopMs, { ...worker, kind: "answered" });
      return reply;
    }),
    (thrown) => settledWithout(jobs, failureOf(backstopMs, thrown)),
  );
};
