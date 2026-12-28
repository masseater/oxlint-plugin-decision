import { ManagedRuntime } from "effect";

import { serveCalls } from "#/call-worker/index.ts";

import { workerServices } from "./services.ts";
import { settleJobs } from "./settle-jobs.ts";

export const serveDecisions = (): void => {
  const runtime = ManagedRuntime.make(workerServices);
  serveCalls({
    settle: (call) => runtime.runPromise(settleJobs(call)),
    close: runtime.disposeEffect,
  });
};
