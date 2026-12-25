import { Config, String as Str } from "effect";

import { CLEF_MODEL } from "#/decision/index.ts";
import type { DecisionProvider } from "#/decision/index.ts";
import { baseUrlFrom } from "#/providers/base-url.ts";

/** @hime5 oxlint-plugin-decision.cloudflare.provider */
export const cloudflare: DecisionProvider = {
  name: "cloudflare",
  requiredEnv: ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"],
  models: CLEF_MODEL,
  endpoint: Config.all({
    api: baseUrlFrom({
      env: "CLOUDFLARE_API_BASE_URL",
      fallback: "https://api.cloudflare.com/client/v4",
    }),
    account: Config.NonEmptyString("CLOUDFLARE_ACCOUNT_ID"),
  }).pipe(Config.map(({ api, account }) => `${api}/accounts/${Str.trim(account)}`)),
};

/** @internal */
export { cloudflareTransport } from "./transport.ts";
