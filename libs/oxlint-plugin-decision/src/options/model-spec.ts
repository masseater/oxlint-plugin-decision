import { Schema } from "effect";

import { decisionModelsText, isDecisionModel } from "#/providers/index.ts";

/** @hime5 oxlint-plugin-decision.model-spec.shortest-id */
const SHORTEST_ID = { minLength: 1 } as const;

/** @hime5 oxlint-plugin-decision.model-spec.decision-model */
const DecisionModelSchema = Schema.String.pipe(
  Schema.refine(isDecisionModel, {
    message: `model must be a decision model: ${decisionModelsText()}`,
    toJsonSchema: () => SHORTEST_ID,
  }),
);

type DecisionModel = typeof DecisionModelSchema.Type;

/** @hime5 oxlint-plugin-decision.model-spec.model-list */
const ModelList: Schema.Codec<readonly DecisionModel[], readonly string[]> =
  Schema.NonEmptyArray(DecisionModelSchema);

/** @hime5 oxlint-plugin-decision.model-spec.model-spec */
export const ModelSpecSchema = Schema.Union([DecisionModelSchema, ModelList], { mode: "oneOf" });
