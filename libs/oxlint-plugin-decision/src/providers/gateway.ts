import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Config, ConfigProvider, Effect, Option, String as Str, pipe } from "effect";

import { TOOL_NAME } from "#/tool-name.ts";

import { Callers } from "./caller.ts";
import { credentialFrom, headerValueFrom } from "./credential.ts";
import { optionalSetting } from "./optional-setting.ts";
import { PRINTABLE_ASCII } from "./printable-ascii.ts";

/** @hime5 oxlint-plugin-decision.gateway.api-token */
const API_TOKEN = "CLOUDFLARE_API_TOKEN";

/** @hime5 oxlint-plugin-decision.gateway.account-id */
const ACCOUNT_ID = "CLOUDFLARE_ACCOUNT_ID";

/** @hime5 oxlint-plugin-decision.gateway.gateway-id */
const GATEWAY_ID = "CLOUDFLARE_AI_GATEWAY_ID";

/** @hime5 oxlint-plugin-decision.gateway.default-gateway */
const DEFAULT_GATEWAY = "default";

/** @hime5 oxlint-plugin-decision.gateway.gateway-env */
export const GATEWAY_ENV = [API_TOKEN, ACCOUNT_ID] as const;

/** @hime5 oxlint-plugin-decision.gateway.plain-id */
const PLAIN_ID = /^[\w-]+$/u;

/** @hime5 oxlint-plugin-decision.gateway.account */
export const account = Config.NonEmptyString(ACCOUNT_ID).pipe(Config.map(Str.trim));

/** @hime5 oxlint-plugin-decision.gateway.settings */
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
    env: GATEWAY_ID,
    read: headerValueFrom,
    fallback: DEFAULT_GATEWAY,
  }),
  collectLog: optionalSetting({
    env: "CLOUDFLARE_AI_GATEWAY_COLLECT_LOG",
    read: Config.Boolean,
    fallback: false,
  }),
});

/** @hime5 oxlint-plugin-decision.gateway.json-escape */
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

/** @hime5 oxlint-plugin-decision.gateway.gateway-path */
export const gatewayPath = Config.all({
  account,
  gateway: optionalSetting({ env: GATEWAY_ID, read: Config.String, fallback: DEFAULT_GATEWAY }),
}).pipe(Config.map(({ account: id, gateway }) => `${id}/${gateway}`));

export const throughGateway = Effect.fn(function* throughGateway(cwd: string) {
  const { token, gateway, collectLog } = yield* settings;
  const callers = yield* Callers;
  const caller = yield* callers.at(cwd);
  return {
    token,
    gateway,
    collectLog: String(collectLog),
    metadata: asciiJson({ tool: TOOL_NAME, ...caller }),
  };
});
