import type { RuleOptionsSchema } from "@oxlint/plugins";
import { Option, Predicate, Schema, Array as Arr, pipe, Function as Fn } from "effect";

import { ModelSpecSchema, STRICT, checked, modelIdsOf, resolveModel } from "#/decision/index.ts";
import type { DecisionProvider, ResolvedRule } from "#/decision/index.ts";

/**
 * Argument count at which the dual override function is called data-first with the rule.
 * @hime5 oxlint-plugin-decision.override.data-first-arity-3
 */
const DATA_FIRST_ARITY_3 = 3;

/**
 * Per-rule options a lint config may set, currently only the model or models that judge the rule.
 */
const RuleOverrideSchema = Schema.Struct({
  model: Schema.optionalKey(ModelSpecSchema),
});

/**
 * JSON Schema oxlint validates per-rule options against: an optional non-empty model id or list of
 * model ids.
 * @hime5 oxlint-plugin-decision.override.rule-options-schema
 */
export const RULE_OPTIONS_SCHEMA = [
  {
    type: "object",
    additionalProperties: false,
    properties: {
      model: {
        oneOf: [
          { type: "string", minLength: 1 },
          { type: "array", minItems: 1, items: { type: "string", minLength: 1 } },
        ],
      },
    },
  },
] satisfies RuleOptionsSchema;

/** Strictly decodes the raw per-rule options a config gives. */
const decodeOverride = Schema.decodeUnknownResult(RuleOverrideSchema, STRICT);

/**
 * Applies the model chosen in a rule's config options to the resolved rule, keeping its default
 * models when none is given.
 */
export const overrideRule: {
  (
    raw: unknown,
    providers: Readonly<Record<string, DecisionProvider>>,
  ): (rule: ResolvedRule) => ResolvedRule;
  (
    rule: ResolvedRule,
    raw: unknown,
    providers: Readonly<Record<string, DecisionProvider>>,
  ): ResolvedRule;
} = Fn.dual(
  DATA_FIRST_ARITY_3,
  (
    rule: ResolvedRule,
    raw: unknown,
    providers: Readonly<Record<string, DecisionProvider>>,
  ): ResolvedRule => {
    if (Predicate.isUndefined(raw)) {
      return rule;
    }
    const { model } = checked(decodeOverride, raw, `options for rule "${rule.id}"`);
    return {
      ...rule,
      models: Option.match(Option.fromUndefinedOr(model), {
        onNone: () => rule.models,
        onSome: (spec) =>
          pipe(
            modelIdsOf(spec),
            Arr.map((id) => resolveModel(id, providers)),
          ),
      }),
    };
  },
);
