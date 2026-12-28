import type { Config, Effect, Redacted, Schema } from "effect";

import type { AppContexts } from "./app-context.ts";
import type { fileWires } from "./wire.ts";

/** @hime5 oxlint-plugin-decision.provider.route */
export interface Route {
  readonly endpoint: string;
  readonly cwd: string;
}

/** @hime5 oxlint-plugin-decision.provider.system-one-call */
export interface SystemOneCall {
  readonly url: string;
  readonly model: string;
  readonly token: Redacted.Redacted;
  readonly headers: Readonly<Record<string, string>>;
  readonly reply: "bare" | "enveloped";
}

/** @hime5 oxlint-plugin-decision.provider.decision-provider */
export interface DecisionProvider {
  readonly name: string;
  readonly requiredEnv: readonly string[];
  readonly models: Schema.Codec<string>;
  readonly modelsText: string;
  readonly endpoint: Config.Config<string>;
  readonly windowTokens: (model: string) => number;
  readonly wires: typeof fileWires;
  readonly call: (
    route: Route,
    model: string,
  ) => Effect.Effect<SystemOneCall, Config.ConfigError, AppContexts>;
}
