import { Context, Effect, ManagedRuntime } from "effect";

import { serveCalls } from "#/call-worker/index.ts";
import { Troubles } from "#/troubles.ts";

import { workerServices } from "./services.ts";
import { settleJobs } from "./settle-jobs.ts";

export const serveDecisions = (): void => {
  const runtime = ManagedRuntime.make(workerServices);
  const close = Effect.gen(function* close() {
    const services = yield* runtime.contextEffect;
    const { take } = Context.get(services, Troubles);
    yield* runtime.disposeEffect;
    return yield* take;
  });
  serveCalls({ settle: (call) => runtime.runPromise(settleJobs(call)), close });
};
