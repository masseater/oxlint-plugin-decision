import { Config, Effect, Redacted, Schema } from "effect";

import { baseUrlFrom, requestUrl } from "#/providers/base-url.ts";
import { credentialFrom } from "#/providers/credential.ts";
import { GATEWAY_ENV, gatewayPath, throughGateway } from "#/providers/gateway.ts";
import type { DecisionProvider } from "#/providers/provider.ts";
import { fileWires, snippetWires } from "#/providers/wire.ts";

/** @hime5 oxlint-plugin-decision.openrouter.api-key */
const API_KEY = "OPENROUTER_API_KEY";

/** @hime5 oxlint-plugin-decision.openrouter.base-url */
const BASE_URL = "OPENROUTER_BASE_URL";

/** @hime5 oxlint-plugin-decision.openrouter.model */
const VENDOR_MODEL = /^~?[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._:-]*$/u;

/** @hime5 oxlint-plugin-decision.openrouter.jev-model */
const JEV = /^~?typesafe\/jev-/u;

/** @hime5 oxlint-plugin-decision.openrouter.window-tokens */
const WINDOW_TOKENS = 64_000;

/** @hime5 oxlint-plugin-decision.openrouter.provider */
export const openrouter = {
  name: "openrouter",
  requiredEnv: [API_KEY, ...GATEWAY_ENV],
  models: Schema.TemplateLiteral([Schema.String, "/", Schema.String]).check(
    Schema.isPattern(VENDOR_MODEL),
  ),
  modelsText: '"openrouter/<vendor>/<model>"',
  endpoint: Config.all({
    own: baseUrlFrom({ env: BASE_URL, fallback: "" }),
    path: gatewayPath,
  }).pipe(
    Config.map(
      ({ own, path }) => own || `https://gateway.ai.cloudflare.com/v1/${path}/openrouter/v1`,
    ),
  ),
  wires: (model, asks) => {
    if (JEV.test(model)) {
      return fileWires(WINDOW_TOKENS, asks);
    }
    return snippetWires(WINDOW_TOKENS, asks);
  },
  call: Effect.fn(function* callThroughGateway({ endpoint, cwd }, model) {
    const gateway = yield* throughGateway(cwd);
    const token = yield* credentialFrom(API_KEY);
    const url = yield* requestUrl({ env: BASE_URL, url: `${endpoint}/decisions` });
    return {
      url,
      model,
      token,
      headers: {
        "cf-aig-authorization": `Bearer ${Redacted.value(gateway.token)}`,
        "cf-aig-collect-log": gateway.collectLog,
        "cf-aig-metadata": gateway.metadata,
      },
      reply: { kind: "bare" },
    };
  }),
} as const satisfies DecisionProvider;
