import type { Config, Effect, Redacted, Schema } from "effect";

import type { Ask } from "#/ask/index.ts";

import type { Callers } from "./caller.ts";
import type { Wire } from "./wire.ts";

/** @hime5 oxlint-plugin-decision.provider.route */
export interface Route {
  readonly endpoint: string;
  readonly cwd: string;
}

/** @hime5 oxlint-plugin-decision.provider.reply-shape */
type ReplyShape =
  | { readonly kind: "bare" }
  | { readonly kind: "enveloped"; readonly windowTokens: number };

/** @hime5 oxlint-plugin-decision.provider.decision-call */
export interface DecisionCall {
  readonly url: string;
  readonly model: string;
  readonly token: Redacted.Redacted;
  readonly headers: Readonly<Record<string, string>>;
  readonly reply: ReplyShape;
}

/** @hime5 oxlint-plugin-decision.provider.decision-provider */
export interface DecisionProvider {
  readonly name: string;
  readonly requiredEnv: readonly string[];
  readonly models: Schema.Codec<string>;
  readonly modelsText: string;
  readonly endpoint: Config.Config<string>;
  readonly wires: <Asked extends Ask>(
    model: string,
    asks: readonly Asked[],
  ) => readonly Wire<Asked>[];
  readonly call: (
    route: Route,
    model: string,
  ) => Effect.Effect<DecisionCall, Config.ConfigError, Callers>;
}
