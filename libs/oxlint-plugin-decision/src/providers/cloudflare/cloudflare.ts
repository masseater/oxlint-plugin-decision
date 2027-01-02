import { baseName } from "@r_masseater/quinvaro";
import { Array as Arr, Config, Effect, Option, Record as Rec, Schema, pipe } from "effect";

import { baseUrlFrom, requestUrl } from "#/providers/base-url.ts";
import { GATEWAY_ENV, account, throughGateway } from "#/providers/gateway.ts";
import type { DecisionProvider } from "#/providers/provider.ts";
import { snippetWires } from "#/providers/wire.ts";

/** @hime5 oxlint-plugin-decision.cloudflare.base-url */
const BASE_URL = "CLOUDFLARE_API_BASE_URL";

/** @hime5 oxlint-plugin-decision.cloudflare.models */
const ClefModel = Schema.Literals([
  "@cf/cloudflare/clef",
  "@cf/cloudflare/clef-2",
  "@cf/cloudflare/clef-flash",
  "@cf/cloudflare/clef-omni",
]);

/** @hime5 oxlint-plugin-decision.cloudflare.window-tokens */
const WINDOW_TOKENS = {
  "@cf/cloudflare/clef": 65_536,
  "@cf/cloudflare/clef-2": 65_536,
  "@cf/cloudflare/clef-flash": 24_576,
  "@cf/cloudflare/clef-omni": 64_000,
} as const satisfies Readonly<Record<typeof ClefModel.Type, number>>;

const windowOf = (model: string): number =>
  Option.getOrThrow(Rec.get<string, number>(WINDOW_TOKENS, model));

const modelsText = (models: typeof ClefModel.literals): string => {
  const names = pipe(
    models,
    Arr.map((model) => `"cloudflare/${model}"`),
  );
  return new Intl.ListFormat("en-GB", { type: "disjunction" }).format(names);
};

/** @hime5 oxlint-plugin-decision.cloudflare.provider */
export const cloudflare = {
  name: "cloudflare",
  requiredEnv: GATEWAY_ENV,
  models: ClefModel,
  modelsText: modelsText(ClefModel.literals),
  endpoint: Config.all({
    api: baseUrlFrom({
      env: BASE_URL,
      fallback: "https://api.cloudflare.com/client/v4",
    }),
    account,
  }).pipe(Config.map((at) => `${at.api}/accounts/${at.account}`)),
  wires: (model, asks) => snippetWires(windowOf(model), asks),
  call: Effect.fn(function* callWorkersAi({ endpoint, cwd }, model) {
    const { token, gateway, collectLog, metadata } = yield* throughGateway(cwd);
    const url = yield* requestUrl({ env: BASE_URL, url: `${endpoint}/ai/run/${model}` });
    return {
      url,
      model: baseName(model),
      token,
      headers: {
        "cf-aig-collect-log": collectLog,
        "cf-aig-gateway-id": gateway,
        "cf-aig-metadata": metadata,
      },
      reply: { kind: "enveloped", windowTokens: windowOf(model) },
    };
  }),
} as const satisfies DecisionProvider;
