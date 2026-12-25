import { Option, Record as Rec, Schema, String as Str, pipe } from "effect";

/** @hime5 oxlint-plugin-decision.models.decision-model-type */
export type DecisionModel =
  | "typesafe/jev-latest"
  | "typesafe/jev-preview"
  | `typesafe/jev-${number}.${number}.${number}`
  | "cloudflare/@cf/cloudflare/clef"
  | "cloudflare/@cf/cloudflare/clef-2"
  | "cloudflare/@cf/cloudflare/clef-flash"
  | "cloudflare/@cf/cloudflare/clef-omni"
  | `openrouter/${string}/${string}`;

/** @hime5 oxlint-plugin-decision.models.jev-model */
export const JEV_MODEL = /^jev-(?:latest|preview|\d+\.\d+\.\d+)$/u;

/** @hime5 oxlint-plugin-decision.models.clef-model */
export const CLEF_MODEL = /^@cf\/cloudflare\/clef(?:-2|-flash|-omni)?$/u;

/** @hime5 oxlint-plugin-decision.models.openrouter-model */
export const OPENROUTER_MODEL = /^~?[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._:-]*$/u;

/** @hime5 oxlint-plugin-decision.models.provider-models */
const PROVIDER_MODELS: Readonly<Record<string, RegExp>> = {
  typesafe: JEV_MODEL,
  cloudflare: CLEF_MODEL,
  openrouter: OPENROUTER_MODEL,
};

/** @hime5 oxlint-plugin-decision.models.provider-separator */
const PROVIDER_SEPARATOR = "/";

/** @hime5 oxlint-plugin-decision.models.start */
const START = 0;

/** @hime5 oxlint-plugin-decision.models.separator-width */
const SEPARATOR_WIDTH = 1;

const providerOf = (model: string): Option.Option<readonly [string, string]> =>
  pipe(
    Str.indexOf(PROVIDER_SEPARATOR)(model),
    Option.map((index) => [
      Str.slice(START, index)(model),
      Str.slice(index + SEPARATOR_WIDTH)(model),
    ]),
  );

const isDecisionModel = (model: string): model is DecisionModel =>
  pipe(
    providerOf(model),
    Option.flatMap(([provider, name]) =>
      pipe(
        Rec.get(PROVIDER_MODELS, provider),
        Option.map((accepted) => accepted.test(name)),
      ),
    ),
    Option.getOrElse(() => false),
  );

/** @hime5 oxlint-plugin-decision.models.decision-model-schema */
export const DecisionModelSchema = Schema.String.pipe(
  Schema.refine(isDecisionModel, {
    message:
      'model must be a decision model: "typesafe/jev-latest", "typesafe/jev-preview", "typesafe/jev-<major>.<minor>.<patch>", "cloudflare/@cf/cloudflare/clef", "clef-2", "clef-flash" or "clef-omni", or "openrouter/<vendor>/<model>"',
  }),
);
