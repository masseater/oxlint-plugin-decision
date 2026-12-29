import { baseName, toJson } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Config,
  ConfigProvider,
  Effect,
  Option,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { baseUrlFrom, requestUrl } from "#/providers/base-url.ts";
import { Callers } from "#/providers/caller.ts";
import { credentialFrom, headerValueFrom } from "#/providers/credential.ts";
import { optionalSetting } from "#/providers/optional-setting.ts";
import { PRINTABLE_ASCII } from "#/providers/printable-ascii.ts";
import type { DecisionProvider } from "#/providers/provider.ts";
import { snippetWires } from "#/providers/wire.ts";
import { TOOL_NAME } from "#/tool-name.ts";

/** @hime5 oxlint-plugin-decision.cloudflare.api-token */
const API_TOKEN = "CLOUDFLARE_API_TOKEN";

/** @hime5 oxlint-plugin-decision.cloudflare.account-id */
const ACCOUNT_ID = "CLOUDFLARE_ACCOUNT_ID";

/** @hime5 oxlint-plugin-decision.cloudflare.base-url */
const BASE_URL = "CLOUDFLARE_API_BASE_URL";

/** @hime5 oxlint-plugin-decision.cloudflare.plain-id */
const PLAIN_ID = /^[\w-]+$/u;

/** @hime5 oxlint-plugin-decision.cloudflare.account */
const account = Config.NonEmptyString(ACCOUNT_ID).pipe(Config.map(Str.trim));

/** @hime5 oxlint-plugin-decision.cloudflare.settings */
const settings = Config.all({
  account: account.pipe(
    Config.flatMap((id) => {
      if (PLAIN_ID.test(id)) {
        return Config.succeed(id);
      }
      const message = `${ACCOUNT_ID} must be the account id alone`;
      return Config.fail(new ConfigProvider.SourceError({ message }));
    }),
  ),
  token: credentialFrom(API_TOKEN),
  gateway: optionalSetting({
    env: "CLOUDFLARE_AI_GATEWAY_ID",
    read: headerValueFrom,
    fallback: "default",
  }),
  collectLog: optionalSetting({
    env: "CLOUDFLARE_AI_GATEWAY_COLLECT_LOG",
    read: Config.Boolean,
    fallback: false,
  }),
});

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

/** @hime5 oxlint-plugin-decision.cloudflare.json-escape */
const JSON_ESCAPE = { unitAt: 0, radix: 16, digits: 4 };

const inAscii = (unit: string): string => {
  if (PRINTABLE_ASCII.test(unit)) {
    return unit;
  }
  return Str.codePointAt(unit, JSON_ESCAPE.unitAt).pipe(
    Option.map((code) => code.toString(JSON_ESCAPE.radix)),
    Option.map(Str.padStart(JSON_ESCAPE.digits, "0")),
    Option.match({ onNone: () => "", onSome: (digits) => `\\u${digits}` }),
  );
};

const asciiJson = (value: unknown): string =>
  pipe(toJson(value), Str.split(""), Arr.map(inAscii), Arr.join(""));

/** @hime5 oxlint-plugin-decision.cloudflare.provider */
export const cloudflare = {
  name: "cloudflare",
  requiredEnv: [API_TOKEN, ACCOUNT_ID],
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
    const { token, gateway, collectLog } = yield* settings;
    const url = yield* requestUrl({ env: BASE_URL, url: `${endpoint}/ai/run/${model}` });
    const callers = yield* Callers;
    const caller = yield* callers.at(cwd);
    return {
      url,
      model: baseName(model),
      token,
      headers: {
        "cf-aig-gateway-id": gateway,
        "cf-aig-collect-log": String(collectLog),
        "cf-aig-metadata": asciiJson({ tool: TOOL_NAME, ...caller }),
      },
      reply: { kind: "enveloped", windowTokens: windowOf(model) },
    };
  }),
} as const satisfies DecisionProvider;
