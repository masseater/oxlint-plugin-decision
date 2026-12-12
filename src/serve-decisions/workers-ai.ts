import { toJson } from "@r_masseater/node-repo/text";
import { Array as Arr, Config, Effect, Option, String as Str, pipe } from "effect";

import { PREFIX } from "#/decision/index.ts";
import type { WireRequest } from "#/decision/index.ts";

import { appContext } from "./app-context.ts";
import { sendSystemOne } from "./system-one.ts";
import { stripTrailingSlashes } from "./typesafe.ts";

/** @hime5 oxlint-plugin-decision.workers-ai.default-gateway */
const DEFAULT_GATEWAY = "default";

/** @hime5 oxlint-plugin-decision.workers-ai.default-api-url */
const DEFAULT_API_URL = "https://api.cloudflare.com/client/v4";

/** @hime5 oxlint-plugin-decision.workers-ai.run-path */
const RUN_PATH = "/ai/run";

/** @hime5 oxlint-plugin-decision.workers-ai.model-name */
const SEPARATOR = "/";

const accountUrl = ({ api, account }: Readonly<{ api: string; account: string }>): string =>
  `${stripTrailingSlashes(Str.trim(api))}/accounts/${Str.trim(account)}`;

/**
 * @hime5 oxlint-plugin-decision.workers-ai.endpoint
 * @internal
 */
export const workersAiEndpoint: Config.Config<string> = Config.all({
  api: Config.String("CLOUDFLARE_API_BASE_URL").pipe(Config.withDefault(DEFAULT_API_URL)),
  account: Config.NonEmptyString("CLOUDFLARE_ACCOUNT_ID"),
}).pipe(Config.map(accountUrl));

const modelNameOf = (model: string): string =>
  pipe(
    Str.split(model, SEPARATOR),
    Arr.last,
    Option.filter(Str.isNonEmpty),
    Option.getOrElse(() => model),
  );

/** @internal */
export const sendWorkersAi = Effect.fn("sendWorkersAi")(function* sendWorkersAi(
  endpoint: string,
  wire: WireRequest,
) {
  const token = yield* Config.Redacted("CLOUDFLARE_API_TOKEN");
  const gateway = yield* Config.NonEmptyString("CLOUDFLARE_AI_GATEWAY_ID").pipe(
    Config.withDefault(DEFAULT_GATEWAY),
  );
  const collectLog = yield* Config.Boolean("CLOUDFLARE_AI_GATEWAY_COLLECT_LOG").pipe(
    Config.withDefault(false),
  );
  const app = yield* appContext;
  const decided = yield* sendSystemOne(
    {
      url: `${endpoint}${RUN_PATH}/${wire.model}`,
      model: modelNameOf(wire.model),
      token,
      headers: {
        "cf-aig-gateway-id": gateway,
        "cf-aig-collect-log": String(collectLog),
        "cf-aig-metadata": toJson({ tool: PREFIX, ...app }),
      },
      envelope: true,
    },
    wire,
  );
  return { model: wire.model, answers: decided.answers };
});
