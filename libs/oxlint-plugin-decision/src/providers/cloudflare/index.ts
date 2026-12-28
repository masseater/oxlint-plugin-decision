import { baseName, toJson } from "@r_masseater/quinvaro";
import { Config, Effect, Schema, String as Str } from "effect";

import { AppContexts } from "#/providers/app-context.ts";
import { baseUrlFrom } from "#/providers/base-url.ts";
import type { DecisionProvider } from "#/providers/provider.ts";
import { snippetWires } from "#/providers/wire.ts";
import { TOOL_NAME } from "#/tool-name.ts";

/** @hime5 oxlint-plugin-decision.cloudflare.api-token */
const API_TOKEN = "CLOUDFLARE_API_TOKEN";

/** @hime5 oxlint-plugin-decision.cloudflare.account-id */
const ACCOUNT_ID = "CLOUDFLARE_ACCOUNT_ID";

/** @hime5 oxlint-plugin-decision.cloudflare.default-gateway */
const DEFAULT_GATEWAY = "default";

/** @hime5 oxlint-plugin-decision.cloudflare.settings */
const settings = Config.all({
  token: Config.Redacted(API_TOKEN),
  gateway: Config.NonEmptyString("CLOUDFLARE_AI_GATEWAY_ID").pipe(
    Config.withDefault(DEFAULT_GATEWAY),
  ),
  collectLog: Config.Boolean("CLOUDFLARE_AI_GATEWAY_COLLECT_LOG").pipe(Config.withDefault(false)),
});

/** @hime5 oxlint-plugin-decision.cloudflare.provider */
export const cloudflare = {
  name: "cloudflare",
  requiredEnv: [API_TOKEN, ACCOUNT_ID],
  models: Schema.Literals([
    "@cf/cloudflare/clef",
    "@cf/cloudflare/clef-2",
    "@cf/cloudflare/clef-flash",
    "@cf/cloudflare/clef-omni",
  ]),
  modelIds: '"cloudflare/@cf/cloudflare/clef", "clef-2", "clef-flash" or "clef-omni"',
  endpoint: Config.all({
    api: baseUrlFrom({
      env: "CLOUDFLARE_API_BASE_URL",
      fallback: "https://api.cloudflare.com/client/v4",
    }),
    account: Config.NonEmptyString(ACCOUNT_ID),
  }).pipe(Config.map(({ api, account }) => `${api}/accounts/${Str.trim(account)}`)),
  wires: snippetWires,
  call: Effect.fn(function* callWorkersAi({ endpoint, cwd }, model) {
    const { token, gateway, collectLog } = yield* settings;
    const apps = yield* AppContexts;
    const app = yield* apps.at(cwd);
    return {
      url: `${endpoint}/ai/run/${model}`,
      model: baseName(model),
      token,
      headers: {
        "cf-aig-gateway-id": gateway,
        "cf-aig-collect-log": String(collectLog),
        "cf-aig-metadata": toJson({ tool: TOOL_NAME, ...app }),
      },
      reply: "enveloped",
    };
  }),
} as const satisfies DecisionProvider;
