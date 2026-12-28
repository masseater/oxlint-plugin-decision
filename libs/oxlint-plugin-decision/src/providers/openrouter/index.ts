import { Schema } from "effect";

import { bareCall } from "#/providers/bare-call.ts";
import { baseUrlFrom } from "#/providers/base-url.ts";
import type { DecisionProvider } from "#/providers/provider.ts";
import { fileWires, snippetWires } from "#/providers/wire.ts";

/** @hime5 oxlint-plugin-decision.openrouter.api-key */
const API_KEY = "OPENROUTER_API_KEY";

/** @hime5 oxlint-plugin-decision.openrouter.base-url */
const BASE_URL = "OPENROUTER_BASE_URL";

/** @hime5 oxlint-plugin-decision.openrouter.model */
const VENDOR_MODEL = /^~?[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._:-]*$/u;

/** @hime5 oxlint-plugin-decision.openrouter.jev-model */
const JEV = /^~?typesafe\/jev-/u;

/** @hime5 oxlint-plugin-decision.openrouter.window-tokens */
const WINDOW_TOKENS = 64_000;

/** @hime5 oxlint-plugin-decision.openrouter.provider */
export const openrouter = {
  name: "openrouter",
  requiredEnv: [API_KEY],
  models: Schema.TemplateLiteral([Schema.String, "/", Schema.String]).check(
    Schema.isPattern(VENDOR_MODEL),
  ),
  modelsText: '"openrouter/<vendor>/<model>"',
  endpoint: baseUrlFrom({ env: BASE_URL, fallback: "https://openrouter.ai/api/v1" }),
  windowTokens: () => WINDOW_TOKENS,
  wires: (window, asks) => {
    if (JEV.test(window.model)) {
      return fileWires(window, asks);
    }
    return snippetWires(window, asks);
  },
  call: bareCall({ tokenEnv: API_KEY, baseUrlEnv: BASE_URL, path: "/decisions" }),
} as const satisfies DecisionProvider;
