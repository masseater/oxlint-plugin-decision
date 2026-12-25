import { toJson } from "@r_masseater/quinvaro";
import { Config, Effect } from "effect";

import { PREFIX, snippetWires } from "#/decision/index.ts";
import type { WireRequest } from "#/decision/index.ts";
import { modelNameOf } from "#/read-answer.ts";
import { AppContexts, sendSystemOne } from "#/serve-decisions/index.ts";
import type { Route, Transport } from "#/serve-decisions/index.ts";

/** @hime5 oxlint-plugin-decision.cloudflare.default-gateway */
const DEFAULT_GATEWAY = "default";

/** @hime5 oxlint-plugin-decision.cloudflare.run-path */
const RUN_PATH = "/ai/run";

/** @hime5 oxlint-plugin-decision.cloudflare.settings */
const settings = Config.all({
  token: Config.Redacted("CLOUDFLARE_API_TOKEN"),
  gateway: Config.NonEmptyString("CLOUDFLARE_AI_GATEWAY_ID").pipe(
    Config.withDefault(DEFAULT_GATEWAY),
  ),
  collectLog: Config.Boolean("CLOUDFLARE_AI_GATEWAY_COLLECT_LOG").pipe(Config.withDefault(false)),
});

const send = Effect.fn(function* sendWorkersAi({ endpoint, cwd }: Route, request: WireRequest) {
  const { token, gateway, collectLog } = yield* settings;
  const apps = yield* AppContexts;
  const app = yield* apps.at(cwd);
  const { answers } = yield* sendSystemOne(
    {
      url: `${endpoint}${RUN_PATH}/${request.model}`,
      model: modelNameOf(request.model),
      token,
      headers: {
        "cf-aig-gateway-id": gateway,
        "cf-aig-collect-log": String(collectLog),
        "cf-aig-metadata": toJson({ tool: PREFIX, ...app }),
      },
      envelope: true,
    },
    request,
  );
  return { model: request.model, answers };
});

/**
 * @hime5 oxlint-plugin-decision.cloudflare.transport
 * @internal
 */
export const cloudflareTransport: Transport = { wires: snippetWires, send };
