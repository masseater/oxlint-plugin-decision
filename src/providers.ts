import { Array as Arr, Record as Rec, pipe } from "effect";

import type { DecisionProvider } from "#/decision/index.ts";

import { cloudflare } from "./cloudflare.ts";
import { typesafe } from "./typesafe.ts";

/**
 * @hime5 oxlint-plugin-decision.providers.decision-providers
 * @internal
 */
export const decisionProviders: Readonly<Record<string, DecisionProvider>> = Rec.fromEntries(
  pipe(
    [cloudflare, typesafe],
    Arr.map((provider) => [provider.name, provider]),
  ),
);
