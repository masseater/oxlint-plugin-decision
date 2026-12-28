import { afterPrefix } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Record as Rec, Schema, pipe } from "effect";

import { cloudflare } from "./cloudflare/index.ts";
import { openrouter } from "./openrouter/index.ts";
import type { DecisionProvider } from "./provider.ts";
import { typesafe } from "./typesafe/index.ts";

/** @hime5 oxlint-plugin-decision.decision-model.providers */
const decisionProviders = {
  [typesafe.name]: typesafe,
  [cloudflare.name]: cloudflare,
  [openrouter.name]: openrouter,
} as const;

export type ProviderName = keyof typeof decisionProviders;

/** @hime5 oxlint-plugin-decision.decision-model.decision-model */
type DecisionModel = {
  readonly [Name in ProviderName]: `${Name}/${(typeof decisionProviders)[Name]["models"]["Type"]}`;
}[ProviderName];

/** @hime5 oxlint-plugin-decision.decision-model.model-ref */
export interface ModelRef {
  readonly id: string;
  readonly provider: DecisionProvider & { readonly name: ProviderName };
  readonly model: string;
}

export const providerNamed = (name: ProviderName): DecisionProvider => decisionProviders[name];

export const modelRefOf = (id: string): Option.Option<ModelRef> =>
  pipe(
    Rec.values(decisionProviders),
    Arr.map((provider) =>
      afterPrefix(`${provider.name}/`)(id).pipe(
        Option.filter(Schema.is(provider.models)),
        Option.map((model): ModelRef => ({ id, provider, model })),
      ),
    ),
    Option.firstSomeOf,
  );

export const isDecisionModel = (id: string): id is DecisionModel => Option.isSome(modelRefOf(id));

export const decisionModelsText = (): string =>
  pipe(
    Rec.values(decisionProviders),
    Arr.map(({ modelsText }) => modelsText),
    (texts) => new Intl.ListFormat("en", { type: "disjunction" }).format(texts),
  );
