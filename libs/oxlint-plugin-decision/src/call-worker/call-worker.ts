import { reasonOf } from "@r_masseater/quinvaro";
import { Array as Arr, Cause, Duration, Effect, pipe } from "effect";

import type { NoAnswer } from "#/ask/index.ts";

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

const giveUpWorker = Effect.fn(function* giveUpWorker(backstopMs: number, reason: string) {
  if (reason === SYNCKIT_TIMEOUT) {
    yield* forgetWorker(backstopMs);
    const message = `it did not answer within ${Duration.format(Duration.millis(backstopMs))}`;
    return { kind: "late", cause: { kind: "worker-failure", message } } satisfies NoAnswer;
  }
  const cause = { kind: "worker-failure", message: reason } as const;
  yield* retireWorker(backstopMs, cause);
  return { kind: "failed", cause } satisfies NoAnswer;
});

const answeredBy = Effect.fn(function* answeredBy(call: JobsCall, backstopMs: number) {
  const worker = yield* workerWith(backstopMs);
  if (worker.kind === "resting") {
    return settledWithout(call, { kind: "failed", cause: worker.cause });
  }
  const reply = worker.call(posted(call));
  yield* keepWorker(backstopMs, worker);
  return reply;
});

export const callWorker = (call: JobsCall): Effect.Effect<WorkerReply> => {
  const backstopMs = call.timeoutMs + MARGIN_MS;
  return answeredBy(call, backstopMs).pipe(
    Effect.catchCause((cause) =>
      giveUpWorker(backstopMs, cause.pipe(Cause.squash, reasonOf)).pipe(
        Effect.map((noAnswer) => settledWithout(call, noAnswer)),
      ),
    ),
  );
};
