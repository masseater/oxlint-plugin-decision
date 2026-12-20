import { Config, Effect, String as Str } from "effect";

import type { WireRequest } from "#/decision/index.ts";

import { sendSystemOne } from "./system-one.ts";
import { stripTrailingSlashes } from "./typesafe.ts";

/** @hime5 oxlint-plugin-decision.openrouter.default-base-url */
const DEFAULT_BASE_URL = "https://openrouter.ai/api/v1";

/** @hime5 oxlint-plugin-decision.openrouter.decisions-path */
const DECISIONS_PATH = "/decisions";

/**
 * @hime5 oxlint-plugin-decision.openrouter.endpoint
 * @internal
 */
export const openrouterEndpoint: Config.Config<string> = Config.String("OPENROUTER_BASE_URL").pipe(
  Config.withDefault(DEFAULT_BASE_URL),
  Config.map((url) => stripTrailingSlashes(Str.trim(url))),
);

/** @internal */
export const sendOpenrouter = Effect.fn(function* sendOpenrouter(
  endpoint: string,
  wire: WireRequest,
) {
  const token = yield* Config.Redacted("OPENROUTER_API_KEY");
  return yield* sendSystemOne(
    {
      url: `${endpoint}${DECISIONS_PATH}`,
      model: wire.model,
      token,
      headers: {},
      envelope: false,
    },
    wire,
  );
});
