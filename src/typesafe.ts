import { JEV_MODEL } from "#/decision/index.ts";

import { syncProvider } from "./sync-provider.ts";

/**
 * Decision provider that asks the models served by Typesafe, needing its API key.
 * @hime5 oxlint-plugin-decision.typesafe.provider
 */
export const typesafe = syncProvider({
  name: "typesafe",
  worker: "typesafe-worker",
  requiredEnv: ["TYPESAFE_API_KEY"],
  models: JEV_MODEL,
});
