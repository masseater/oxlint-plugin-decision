import { JEV_MODEL } from "#/decision/index.ts";

import { syncProvider } from "./sync-provider.ts";

/** @hime5 oxlint-plugin-decision.typesafe.provider Decision provider that asks the models served by Typesafe, needing its API key. */
export const typesafe = syncProvider({
  name: "typesafe",
  worker: "typesafe-worker",
  requiredEnv: ["TYPESAFE_API_KEY"],
  models: JEV_MODEL,
});
