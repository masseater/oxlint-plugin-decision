import { groupOf, toJson } from "@r_masseater/node-repo/text";
import { Config, Effect, Option, String as Str } from "effect";

import { PREFIX } from "#/decision/index.ts";
import type { WireRequest } from "#/decision/index.ts";

import { appContext } from "./app-context.ts";
import { sendSystemOne } from "./system-one.ts";

/**
 * AI Gateway that requests go through when none is configured.
 * @hime5 oxlint-plugin-decision.workers-ai.default-gateway
 */
const DEFAULT_GATEWAY = "default";

/**
 * Cloudflare API base used when no other is configured.
 * @hime5 oxlint-plugin-decision.workers-ai.default-api-url
 */
const DEFAULT_API_URL = "https://api.cloudflare.com/client/v4";

/**
 * Path under an account that runs a Workers AI model.
 * @hime5 oxlint-plugin-decision.workers-ai.run-path
 */
const RUN_PATH = "/ai/run";

/**
 * Slashes at the end of a configured API base, removed before paths are added.
 * @hime5 oxlint-plugin-decision.workers-ai.trailing-slashes
 */
const TRAILING_SLASHES = /\/+$/u;

/**
 * Last segment of a model id, the bare name the model server expects.
 * @hime5 oxlint-plugin-decision.workers-ai.model-name
 */
const MODEL_NAME = /(?<name>[^/]+)$/u;

/** Builds the Cloudflare API address of an account from the API base and account id. */
const accountUrl = ({ api, account }: Readonly<{ api: string; account: string }>): string =>
  `${Str.replace(TRAILING_SLASHES, "")(Str.trim(api))}/accounts/${Str.trim(account)}`;

/**
 * Cloudflare account address read from the environment, under which Workers AI models run.
 * @internal
 * @hime5 oxlint-plugin-decision.workers-ai.endpoint
 */
export const workersAiEndpoint: Config.Config<string> = Config.all({
  api: Config.String("CLOUDFLARE_API_BASE_URL").pipe(Config.withDefault(DEFAULT_API_URL)),
  account: Config.NonEmptyString("CLOUDFLARE_ACCOUNT_ID"),
}).pipe(Config.map(accountUrl));

/** Reads the bare model name from a model id, keeping the id when it has no slash. */
const modelNameOf = (model: string): string =>
  Str.match(MODEL_NAME)(model).pipe(
    Option.flatMap(groupOf("name")),
    Option.getOrElse(() => model),
  );

/**
 * Asks a Workers AI model the decision questions through the AI Gateway, tagging the request with
 * the tool and app.
 * @internal
 */
export const sendWorkersAi = Effect.fn("sendWorkersAi")(function* sendWorkersAi(
  endpoint: string,
  wire: WireRequest,
) {
  const token = yield* Config.Redacted("CLOUDFLARE_API_TOKEN");
  const gateway = yield* Config.NonEmptyString("CLOUDFLARE_AI_GATEWAY_ID").pipe(
    Config.withDefault(DEFAULT_GATEWAY),
  );
  const app = yield* appContext;
  const decided = yield* sendSystemOne(
    {
      url: `${endpoint}${RUN_PATH}/${wire.model}`,
      model: modelNameOf(wire.model),
      token,
      headers: {
        "cf-aig-gateway-id": gateway,
        "cf-aig-metadata": toJson({ tool: PREFIX, ...app }),
      },
      envelope: true,
    },
    wire,
  );
  return { model: wire.model, answers: decided.answers };
});
