import { Schema } from "effect";

/**
 * Model identifiers a rule may ask for, naming a Typesafe jev version or a Cloudflare clef variant
 * with the provider prefix.
 */
export type DecisionModel =
  | "typesafe/jev-latest"
  | `typesafe/jev-${number}.${number}`
  | "cloudflare/@cf/cloudflare/clef"
  | "cloudflare/@cf/cloudflare/clef-flash"
  | "cloudflare/@cf/cloudflare/clef-omni";

/**
 * Pattern of Typesafe jev model names after the provider prefix, latest or a major.minor version,
 * used to route a model to that provider.
 * @hime5 oxlint-plugin-decision.models.jev-model
 */
export const JEV_MODEL = /^jev-(?:latest|\d+\.\d+)$/u;

/**
 * Pattern of Cloudflare clef model names after the provider prefix, including the flash and omni
 * variants, used to route a model to Workers AI.
 * @hime5 oxlint-plugin-decision.models.clef-model
 */
export const CLEF_MODEL = /^@cf\/cloudflare\/clef(?:-flash|-omni)?$/u;

/**
 * Pattern of every full model identifier with its provider prefix, used to validate the model named
 * in plugin and rule options.
 * @hime5 oxlint-plugin-decision.models.decision-model
 */
const DECISION_MODEL =
  /^(?:typesafe\/jev-(?:latest|\d+\.\d+)|cloudflare\/@cf\/cloudflare\/clef(?:-flash|-omni)?)$/u;

/** Type guard telling whether a configured string is one of the supported model identifiers. */
const isDecisionModel = (model: string): model is DecisionModel => DECISION_MODEL.test(model);

/**
 * Schema that rejects an unsupported model in options with a message listing the accepted
 * identifiers.
 */
export const DecisionModelSchema = Schema.String.pipe(
  Schema.refine(isDecisionModel, {
    message:
      'model must be a decision model: "typesafe/jev-latest", "typesafe/jev-<major>.<minor>", or "cloudflare/@cf/cloudflare/clef", "clef-flash" or "clef-omni"',
  }),
);
