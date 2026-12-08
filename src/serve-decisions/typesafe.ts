import { Config, Effect, String as Str } from "effect";

import type { WireRequest } from "#/decision/index.ts";

import { sendSystemOne } from "./system-one.ts";

/** @hime5 oxlint-plugin-decision.typesafe.default-base-url Typesafe API origin used when no override is configured. */
const DEFAULT_BASE_URL = "https://api.typesafe.ai";

/** @hime5 oxlint-plugin-decision.typesafe.system-one-path Path of the Typesafe System One endpoint. */
const SYSTEM_ONE_PATH = "/v1/systemone";

/** @hime5 oxlint-plugin-decision.typesafe.trailing-slashes Trailing slashes removed from a configured base URL before the path is appended. */
const TRAILING_SLASHES = /\/+$/u;

/** @hime5 oxlint-plugin-decision.typesafe.endpoint Typesafe base URL read from the environment, trimmed, falling back to the public API. @internal */
export const typesafeEndpoint: Config.Config<string> = Config.String("TYPESAFE_BASE_URL").pipe(
  Config.withDefault(DEFAULT_BASE_URL),
  Config.map((url) => Str.replace(TRAILING_SLASHES, "")(Str.trim(url))),
);

/** @internal */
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
