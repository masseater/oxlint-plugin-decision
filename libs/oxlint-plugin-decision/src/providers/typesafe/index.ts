import { JEV_MODEL } from "#/decision/index.ts";
import type { DecisionProvider } from "#/decision/index.ts";
import { baseUrlFrom } from "#/providers/base-url.ts";

/** @hime5 oxlint-plugin-decision.typesafe.provider */
export const typesafe: DecisionProvider = {
  name: "typesafe",
  requiredEnv: ["TYPESAFE_API_KEY"],
  models: JEV_MODEL,
  endpoint: baseUrlFrom({ env: "TYPESAFE_BASE_URL", fallback: "https://api.typesafe.ai" }),
};

/** @internal */
export { typesafeTransport } from "./transport.ts";
