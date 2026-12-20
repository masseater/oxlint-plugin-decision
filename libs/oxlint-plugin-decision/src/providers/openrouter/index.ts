import { OPENROUTER_MODEL } from "#/decision/index.ts";
import { syncProvider } from "#/sync-provider.ts";

/** @hime5 oxlint-plugin-decision.openrouter.provider */
export const openrouter = syncProvider({
  name: "openrouter",
  worker: "providers/openrouter/worker",
  requiredEnv: ["OPENROUTER_API_KEY"],
  models: OPENROUTER_MODEL,
});
