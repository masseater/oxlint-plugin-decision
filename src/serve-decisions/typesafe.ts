import { Config, Effect, String as Str } from "effect";

import type { WireRequest } from "#/decision/index.ts";

import { sendSystemOne } from "./system-one.ts";

/** @hime5 oxlint-plugin-decision.typesafe.default-base-url */
const DEFAULT_BASE_URL = "https://api.typesafe.ai";

/** @hime5 oxlint-plugin-decision.typesafe.system-one-path */
const SYSTEM_ONE_PATH = "/v1/systemone";

/** @hime5 oxlint-plugin-decision.typesafe.trailing-slashes */
const ZERO = 0;

/** @hime5 oxlint-plugin-decision.typesafe.step */
const ONE = 1;

/** @internal */
export const stripTrailingSlashes = (url: string): string => {
  let end = url.length;
  while (end > ZERO && url[end - ONE] === "/") {
    end -= ONE;
  }
  return Str.slice(ZERO, end)(url);
};

/**
 * @hime5 oxlint-plugin-decision.typesafe.endpoint
 * @internal
 */
export const typesafeEndpoint: Config.Config<string> = Config.String("TYPESAFE_BASE_URL").pipe(
  Config.withDefault(DEFAULT_BASE_URL),
  Config.map((url) => stripTrailingSlashes(Str.trim(url))),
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
