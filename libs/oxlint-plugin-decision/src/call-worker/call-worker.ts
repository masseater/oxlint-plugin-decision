import { reasonOf } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, pipe } from "effect";

import type { NoAnswer } from "#/ask/index.ts";
import { runOrElse } from "#/run-or-else.ts";

import { posted } from "./posted-jobs.ts";
import type { JobsCall } from "./posted-jobs.ts";
import { unanswered } from "./settled.ts";
import type { WorkerReply } from "./worker-calls.ts";
import { keepWorker, retireWorker, workerWith } from "./workers.ts";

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

const noAnswerFrom = (thrown: unknown): NoAnswer => {
  const message = reasonOf(thrown);
  if (message === SYNCKIT_TIMEOUT) {
    return { kind: "late", cause: { kind: "timeout" } };
  }
  return { kind: "failed", cause: { kind: "worker-failure", message } };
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
    runOrElse((thrown) => {
      const noAnswer = noAnswerFrom(thrown);
      if (noAnswer.kind === "failed") {
        retireWorker(backstopMs, noAnswer.cause);
      }
      return settledWithout(call, noAnswer);
    }),
  );
};
