import { Effect } from "effect";
import { runAsWorker } from "synckit";

import { received } from "./posted-jobs.ts";
import type { JobsCall, PostedJobs } from "./posted-jobs.ts";
import type { SettledByKey } from "./settled.ts";

/** @hime5 oxlint-plugin-decision.worker-calls.worker-call */
export type WorkerCall = PostedJobs | { readonly kind: "close" };

/** @hime5 oxlint-plugin-decision.worker-calls.worker-reply */
export interface WorkerReply {
  readonly settled: SettledByKey;
  readonly troubles: readonly string[];
  readonly tookMs: number;
}

/** @hime5 oxlint-plugin-decision.worker-calls.service */
interface WorkerService {
  readonly settle: (call: JobsCall) => Promise<WorkerReply>;
  readonly close: Effect.Effect<void>;
}

/** @hime5 oxlint-plugin-decision.worker-calls.nothing-settled */
const NOTHING_SETTLED: WorkerReply = { settled: {}, troubles: [], tookMs: 0 };

export const serveCalls = ({ settle, close }: WorkerService): void => {
  runAsWorker((call: WorkerCall): Promise<WorkerReply> => {
    if (call.kind === "jobs") {
      return settle(received(call));
    }
    return close.pipe(Effect.as(NOTHING_SETTLED), Effect.runPromise);
  });
};
