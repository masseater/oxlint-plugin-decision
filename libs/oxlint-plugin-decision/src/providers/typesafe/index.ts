import { Schema } from "effect";

import { bareCall } from "#/providers/bare-call.ts";
import { baseUrlFrom } from "#/providers/base-url.ts";
import type { DecisionProvider } from "#/providers/provider.ts";
import { fileWires } from "#/providers/wire.ts";

/** @hime5 oxlint-plugin-decision.typesafe.api-key */
const API_KEY = "TYPESAFE_API_KEY";

/** @hime5 oxlint-plugin-decision.typesafe.pinned-jev */
const PINNED_JEV = /^jev-\d+\.\d+\.\d+$/u;

/** @hime5 oxlint-plugin-decision.typesafe.provider */
export const typesafe = {
  name: "typesafe",
  requiredEnv: [API_KEY],
  models: Schema.Union([
    Schema.Literals(["jev-latest", "jev-preview"]),
    Schema.TemplateLiteral(["jev-", Schema.Finite, ".", Schema.Finite, ".", Schema.Finite]).check(
      Schema.isPattern(PINNED_JEV),
    ),
  ]),
  modelIds: '"typesafe/jev-latest", "typesafe/jev-preview", "typesafe/jev-<major>.<minor>.<patch>"',
  endpoint: baseUrlFrom({ env: "TYPESAFE_BASE_URL", fallback: "https://api.typesafe.ai" }),
  wires: fileWires,
  call: bareCall({ tokenEnv: API_KEY, path: "/v1/systemone" }),
} as const satisfies DecisionProvider;
