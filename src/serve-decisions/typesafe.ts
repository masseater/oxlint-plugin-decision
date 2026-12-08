import { Config, Effect, String as Str } from "effect";

import type { WireRequest } from "#/decision/index.ts";

import { sendSystemOne } from "./system-one.ts";

/**
 * Typesafe API origin used when no override is configured.
 * @hime5 oxlint-plugin-decision.typesafe.default-base-url
 */
const DEFAULT_BASE_URL = "https://api.typesafe.ai";

/**
 * Path of the Typesafe System One endpoint.
 * @hime5 oxlint-plugin-decision.typesafe.system-one-path
 */
const SYSTEM_ONE_PATH = "/v1/systemone";

/**
 * Trailing slashes removed from a configured base URL before the path is appended.
 * @hime5 oxlint-plugin-decision.typesafe.trailing-slashes
 */
const TRAILING_SLASHES = /\/+$/u;

/**
 * Typesafe base URL read from the environment, trimmed, falling back to the public API.
 * @internal
 * @hime5 oxlint-plugin-decision.typesafe.endpoint
 */
export const typesafeEndpoint: Config.Config<string> = Config.String("TYPESAFE_BASE_URL").pipe(
  Config.withDefault(DEFAULT_BASE_URL),
  Config.map((url) => Str.replace(TRAILING_SLASHES, "")(Str.trim(url))),
);

/**
 * Sends a decision request to Typesafe's System One endpoint with the configured API key.
 * @internal
 */
export const sendTypesafe = Effect.fn("sendTypesafe")(function* sendTypesafe(
  endpoint: string,
  wire: WireRequest,
) {
  const token = yield* Config.Redacted("TYPESAFE_API_KEY");
  return yield* sendSystemOne(
    {
      url: `${endpoint}${SYSTEM_ONE_PATH}`,
      model: wire.model,
      token,
      headers: {},
      envelope: false,
    },
    wire,
  );
});
