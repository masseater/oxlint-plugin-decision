import { CLEF_MODEL } from "#/decision/index.ts";

import { syncProvider } from "./sync-provider.ts";

/**
 * Decision provider that asks the models served on Cloudflare Workers AI, needing an API token and
 * account id.
 * @hime5 oxlint-plugin-decision.cloudflare.provider
 */
export const cloudflare = syncProvider({
  name: "cloudflare",
  worker: "cloudflare-worker",
  requiredEnv: ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"],
  models: CLEF_MODEL,
});
