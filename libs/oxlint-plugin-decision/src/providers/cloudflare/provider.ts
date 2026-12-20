import { CLEF_MODEL } from "#/decision/index.ts";
import { syncProvider } from "#/sync-provider.ts";

/** @hime5 oxlint-plugin-decision.cloudflare.provider */
export const cloudflare = syncProvider({
  name: "cloudflare",
  worker: "providers/cloudflare/worker",
  requiredEnv: ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"],
  models: CLEF_MODEL,
});
