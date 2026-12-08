import { Array as Arr, Record as Rec, pipe } from "effect";

import type { DecisionProvider } from "#/decision/index.ts";

import { cloudflare } from "./cloudflare.ts";
import { typesafe } from "./typesafe.ts";

/**
 * Every built-in model provider (Cloudflare and typesafe) keyed by its name, for resolving the
 * provider part of a model id.
 * @internal
 * @hime5 oxlint-plugin-decision.providers.decision-providers
 */
export const decisionProviders: Readonly<Record<string, DecisionProvider>> = Rec.fromEntries(
  pipe(
    [cloudflare, typesafe],
    Arr.map((provider) => [provider.name, provider]),
  ),
);
