import { Array as Arr, Schema, pipe } from "effect";

import { bareCall } from "#/providers/bare-call.ts";
import { baseUrlFrom } from "#/providers/base-url.ts";
import type { DecisionProvider } from "#/providers/provider.ts";
import { fileWires } from "#/providers/wire.ts";

/** @hime5 oxlint-plugin-decision.typesafe.api-key */
const API_KEY = "TYPESAFE_API_KEY";

/** @hime5 oxlint-plugin-decision.typesafe.pinned-jev */
const PINNED_JEV = /^jev-\d+\.\d+\.\d+$/u;

/** @hime5 oxlint-plugin-decision.typesafe.jev-aliases */
const JevAlias = Schema.Literals(["jev-latest", "jev-preview"]);

/** @hime5 oxlint-plugin-decision.typesafe.window-tokens */
const WINDOW_TOKENS = 64_000;

/** @hime5 oxlint-plugin-decision.typesafe.base-url */
const BASE_URL = "TYPESAFE_BASE_URL";

/** @hime5 oxlint-plugin-decision.typesafe.provider */
export const typesafe = {
  name: "typesafe",
  requiredEnv: [API_KEY],
  models: Schema.Union([
    JevAlias,
    Schema.TemplateLiteral(["jev-", Schema.Finite, ".", Schema.Finite, ".", Schema.Finite]).check(
      Schema.isPattern(PINNED_JEV),
    ),
  ]),
  modelsText: pipe(
    [...JevAlias.literals, "jev-<major>.<minor>.<patch>"],
    Arr.map((model) => `"typesafe/${model}"`),
    Arr.join(", "),
  ),
  endpoint: baseUrlFrom({ env: BASE_URL, fallback: "https://api.typesafe.ai" }),
  wires: (_model, asks) => fileWires(WINDOW_TOKENS, asks),
  call: bareCall({ tokenEnv: API_KEY, baseUrlEnv: BASE_URL, path: "/v1/systemone" }),
} as const satisfies DecisionProvider;
