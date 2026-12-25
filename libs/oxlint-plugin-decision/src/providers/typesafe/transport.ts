import { Config, Effect } from "effect";

import { fileWires } from "#/decision/index.ts";
import type { WireRequest } from "#/decision/index.ts";
import { sendSystemOne } from "#/serve-decisions/index.ts";
import type { Route, Transport } from "#/serve-decisions/index.ts";

/** @hime5 oxlint-plugin-decision.typesafe.system-one-path */
const SYSTEM_ONE_PATH = "/v1/systemone";

const send = Effect.fn(function* sendTypesafe({ endpoint }: Route, request: WireRequest) {
  const token = yield* Config.Redacted("TYPESAFE_API_KEY");
  const url = `${endpoint}${SYSTEM_ONE_PATH}`;
  return yield* sendSystemOne(
    { url, model: request.model, token, headers: {}, envelope: false },
    request,
  );
});

/**
 * @hime5 oxlint-plugin-decision.typesafe.transport
 * @internal
 */
export const typesafeTransport: Transport = { wires: fileWires, send };
