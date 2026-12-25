import type { Config, Effect } from "effect";
import type { HttpClient } from "effect/http";

import type { Ask, Wire, WireRequest } from "#/decision/index.ts";

import type { AppContexts } from "./app-context.ts";
import type { SendFailure } from "./send-failure.ts";
import type { DecisionResponse } from "./system-one.ts";

/**
 * @hime5 oxlint-plugin-decision.transport.route
 * @internal
 */
export interface Route {
  readonly endpoint: string;
  readonly cwd: string;
}

/**
 * @hime5 oxlint-plugin-decision.transport.transport
 * @internal
 */
export interface Transport {
  readonly wires: <Asked extends Ask>(
    model: string,
    asks: readonly Asked[],
  ) => readonly Wire<Asked>[];
  readonly send: (
    route: Route,
    request: WireRequest,
  ) => Effect.Effect<
    DecisionResponse,
    Config.ConfigError | SendFailure,
    AppContexts | HttpClient.HttpClient
  >;
}
