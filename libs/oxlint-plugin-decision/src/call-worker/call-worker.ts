import { reasonOf } from "@r_masseater/quinvaro";
import { Array as Arr, Duration, Effect, pipe } from "effect";

import type { NoAnswer } from "#/ask/index.ts";
import { runOrElse } from "#/run-or-else.ts";

import { posted } from "./posted-jobs.ts";
import type { JobsCall } from "./posted-jobs.ts";
import { unanswered } from "./settled.ts";
import type { WorkerReply } from "./worker-calls.ts";
import { forgetWorker, keepWorker, retireWorker, workerWith } from "./workers.ts";

/** @hime5 oxlint-plugin-decision.call-worker.margin-ms */
const MARGIN_MS = 30_000;

/** @hime5 oxlint-plugin-decision.call-worker.synckit-timeout */
const SYNCKIT_TIMEOUT = "Internal error: Atomics.wait() failed: timed-out";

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

const giveUpWorker = (backstopMs: number, reason: string): NoAnswer => {
  if (reason === SYNCKIT_TIMEOUT) {
    forgetWorker(backstopMs);
    const message = `it did not answer within ${Duration.format(Duration.millis(backstopMs))}`;
    return { kind: "late", cause: { kind: "worker-failure", message } };
  }
  const cause = { kind: "worker-failure", message: reason } as const;
  retireWorker(backstopMs, cause);
  return { kind: "failed", cause };
};

export const callWorker = (call: JobsCall): WorkerReply => {
  const backstopMs = call.timeoutMs + MARGIN_MS;
  const settling = Effect.sync(() => {
    const worker = workerWith(backstopMs);
    if (worker.kind === "resting") {
      return settledWithout(call, { kind: "failed", cause: worker.cause });
    }
    const reply = worker.call(posted(call));
    keepWorker(backstopMs, worker);
    return reply;
  });
  return settling.pipe(
    runOrElse((thrown) => settledWithout(call, giveUpWorker(backstopMs, reasonOf(thrown)))),
  );
};
