import { Config, Effect } from "effect";

import { fileWires, snippetWires } from "#/decision/index.ts";
import type { Ask, Wire, WireRequest } from "#/decision/index.ts";
import { sendSystemOne } from "#/serve-decisions/index.ts";
import type { Route, Transport } from "#/serve-decisions/index.ts";

/** @hime5 oxlint-plugin-decision.openrouter.jev-model */
const JEV = /^~?typesafe\/jev-/u;

/** @hime5 oxlint-plugin-decision.openrouter.decisions-path */
const DECISIONS_PATH = "/decisions";

const wires = <Asked extends Ask>(
  model: string,
  asks: readonly Asked[],
): readonly Wire<Asked>[] => {
  if (JEV.test(model)) {
    return fileWires(model, asks);
  }
  return snippetWires(model, asks);
};

const send = Effect.fn(function* sendOpenrouter({ endpoint }: Route, request: WireRequest) {
  const token = yield* Config.Redacted("OPENROUTER_API_KEY");
  const url = `${endpoint}${DECISIONS_PATH}`;
  return yield* sendSystemOne(
    { url, model: request.model, token, headers: {}, envelope: false },
    request,
  );
});

/**
 * @hime5 oxlint-plugin-decision.openrouter.transport
 * @internal
 */
export const openrouterTransport: Transport = { wires, send };
