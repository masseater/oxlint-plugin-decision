import { Array as Arr, Record as Rec, pipe } from "effect";

import type { DecisionProvider } from "#/entities/decision/index.ts";

import { cloudflare } from "./cloudflare.ts";
import { typesafe } from "./typesafe.ts";

/** @internal */
export const decisionProviders: Readonly<Record<string, DecisionProvider>> = Rec.fromEntries(
  pipe(
    [cloudflare, typesafe],
    Arr.map((provider) => [provider.name, provider]),
  ),
);
