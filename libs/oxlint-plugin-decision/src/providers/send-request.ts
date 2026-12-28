import { reasonOf } from "@r_masseater/quinvaro";
import { Effect } from "effect";

import { sendDecisionCall } from "./decision-call.ts";
import { providerNamed } from "./decision-model.ts";
import type { ProviderName } from "./decision-model.ts";
import type { Route } from "./provider.ts";
import { failedBecause } from "./send-failure.ts";
import type { WireRequest } from "./wire.ts";

/** @hime5 oxlint-plugin-decision.send-request.destination */
export interface Destination extends Route {
  readonly provider: ProviderName;
  readonly model: string;
}

/** @internal */
export const sendRequest = Effect.fn(function* sendRequest(
  { provider, model, ...route }: Destination,
  request: WireRequest,
) {
  const call = yield* Effect.mapError(providerNamed(provider).call(route, model), (error) =>
    failedBecause({ kind: "unconfigured", message: reasonOf(error) }),
  );
  return yield* sendDecisionCall(call, request, model);
});
