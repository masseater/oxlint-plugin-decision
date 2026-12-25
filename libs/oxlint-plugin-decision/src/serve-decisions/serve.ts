import { Effect, ManagedRuntime } from "effect";
import { runAsWorker } from "synckit";

import type { WorkerMessage, WorkerReply } from "#/decision/index.ts";

import { workerServices } from "./services.ts";
import { settleJobs } from "./settle-jobs.ts";
import type { Transport } from "./transport.ts";

/** @hime5 oxlint-plugin-decision.serve.nothing-settled */
const NOTHING_SETTLED: WorkerReply = { settled: {}, troubles: [], tookMs: 0 };

export const serveDecisions = (transports: Readonly<Record<string, Transport>>): void => {
  const runtime = ManagedRuntime.make(workerServices);
  runAsWorker((message: WorkerMessage): Promise<WorkerReply> => {
    if (message.kind === "jobs") {
      return runtime.runPromise(settleJobs(transports, message));
    }
    return runtime.disposeEffect.pipe(Effect.as(NOTHING_SETTLED), Effect.runPromise);
  });
};
