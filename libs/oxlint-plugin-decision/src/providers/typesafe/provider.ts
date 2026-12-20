import { JEV_MODEL } from "#/decision/index.ts";
import { syncProvider } from "#/sync-provider.ts";

/** @hime5 oxlint-plugin-decision.typesafe.provider */
export const typesafe = syncProvider({
  name: "typesafe",
  worker: "providers/typesafe/worker",
  requiredEnv: ["TYPESAFE_API_KEY"],
  models: JEV_MODEL,
});
