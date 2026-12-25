import { Array as Arr, Record as Rec, pipe } from "effect";

import type { DecisionProvider } from "#/decision/index.ts";

import { cloudflare } from "./cloudflare/index.ts";
import { openrouter } from "./openrouter/index.ts";
import { typesafe } from "./typesafe/index.ts";

/**
 * @hime5 oxlint-plugin-decision.providers.decision-providers
 * @internal
 */
export const decisionProviders: Readonly<Record<string, DecisionProvider>> = Rec.fromEntries(
  pipe(
    [cloudflare, typesafe, openrouter],
    Arr.map((provider) => [provider.name, provider]),
  ),
);

/** @internal */
export { transports } from "./transports.ts";
