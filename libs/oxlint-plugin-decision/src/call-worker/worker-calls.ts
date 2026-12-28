import { Effect } from "effect";
import { runAsWorker } from "synckit";

import type { keyedAsks } from "#/ask/index.ts";
import type { providerNamed } from "#/providers/index.ts";

import type { SettledByKey } from "./settled.ts";

/** @hime5 oxlint-plugin-decision.worker-calls.job */
interface Job {
  readonly provider: Parameters<typeof providerNamed>[0];
  readonly endpoint: string;
  readonly model: string;
  readonly asks: Effect.Success<ReturnType<typeof keyedAsks>>;
}

/** @hime5 oxlint-plugin-decision.worker-calls.jobs-call */
export interface JobsCall {
  readonly kind: "jobs";
  readonly cwd: string;
  readonly leftMs: number;
  readonly timeoutMs: number;
  readonly jobs: readonly Job[];
}

/** @hime5 oxlint-plugin-decision.worker-calls.worker-call */
export type WorkerCall = JobsCall | { readonly kind: "close" };

/** @hime5 oxlint-plugin-decision.worker-calls.worker-reply */
export interface WorkerReply {
  readonly settled: SettledByKey;
  readonly troubles: readonly string[];
  readonly tookMs: number;
}

/** @hime5 oxlint-plugin-decision.worker-calls.service */
interface WorkerService {
  readonly settle: (jobs: JobsCall) => Promise<WorkerReply>;
  readonly close: Effect.Effect<void>;
}

/** @hime5 oxlint-plugin-decision.worker-calls.nothing-settled */
const NOTHING_SETTLED: WorkerReply = { settled: {}, troubles: [], tookMs: 0 };

export const serveCalls = ({ settle, close }: WorkerService): void => {
  runAsWorker((call: WorkerCall): Promise<WorkerReply> => {
    if (call.kind === "jobs") {
      return settle(call);
    }
    return close.pipe(Effect.as(NOTHING_SETTLED), Effect.runPromise);
  });
};
