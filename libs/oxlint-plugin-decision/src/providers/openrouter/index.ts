import { OPENROUTER_MODEL } from "#/decision/index.ts";
import type { DecisionProvider } from "#/decision/index.ts";
import { baseUrlFrom } from "#/providers/base-url.ts";

/** @hime5 oxlint-plugin-decision.openrouter.provider */
export const openrouter: DecisionProvider = {
  name: "openrouter",
  requiredEnv: ["OPENROUTER_API_KEY"],
  models: OPENROUTER_MODEL,
  endpoint: baseUrlFrom({
    env: "OPENROUTER_BASE_URL",
    fallback: "https://openrouter.ai/api/v1",
  }),
};

/** @internal */
export { openrouterTransport } from "./transport.ts";
