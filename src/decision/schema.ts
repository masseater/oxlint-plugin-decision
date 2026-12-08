import { Schema, Array as Arr, Record as Rec, pipe } from "effect";

/**
 * Lowest count of context lines a rule may ask for around a finding.
 * @hime5 oxlint-plugin-decision.schema.none
 */
const NONE = 0;

/**
 * Fewest labels a classify answer needs, since one label cannot classify anything.
 * @hime5 oxlint-plugin-decision.schema.minimum-labels
 */
const MINIMUM_LABELS = 2;

/** Whole count that cannot go below zero, used for context line counts. */
const NonNegativeInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(NONE));

/** Model score between zero and one. */
export const Probability = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }));

/**
 * Lowest score cutoff allowed, so a finding is only reported when the model is fairly sure.
 * @hime5 oxlint-plugin-decision.schema.confident
 */
export const CONFIDENT = 0.8;

/** Score a rule's answer must reach to be reported, bounded below by the confident level. */
export const Cutoff = Schema.Finite.check(
  Schema.isBetween(
    { minimum: CONFIDENT, maximum: 1 },
    { message: `cutoff must be between ${CONFIDENT} and 1` },
  ),
);

/**
 * Kinds of code a decision rule can be asked about: functions, calls, JSX elements or whole files.
 */
export const TargetSchema = Schema.Literals(["function", "call", "jsx", "file"]);

/** What a decision rule does in CI when it cannot ask a model: skip quietly or fail. */
export const CiBehaviorSchema = Schema.Literals(["skip", "fail"]);

/** Whether findings carry the model's explanation, and in plain text or JSON. */
export const ExplainSettingSchema = Schema.Union([
  Schema.Boolean,
  Schema.Literals(["text", "json"]),
]);

/** Kind of surrounding construct a finding can be widened to for context. */
export const EnclosingKindSchema = Schema.Literals(["function", "class", "block"]);

/**
 * How much source a rule sends to the model: the node, file, comment, or a span of lines around it.
 */
export const RuleContextSchema = Schema.Union([
  Schema.Struct({ scope: Schema.Literals(["node", "file", "comment"]) }),
  Schema.Struct({
    scope: Schema.Literal("lines"),
    before: Schema.optionalKey(NonNegativeInt),
    after: Schema.optionalKey(NonNegativeInt),
  }),
  Schema.Struct({ scope: Schema.Literal("enclosing"), kind: EnclosingKindSchema }),
]);

/** Levels a severity answer can report at. */
export const SeveritySchema = Schema.Literals(["info", "warn", "error"]);

/** Name of one category a classify answer can choose. */
const Label = Schema.NonEmptyString;

/** Answer shape where the model says yes or no to the rule's question. */
const BooleanAnswer = Schema.Struct({ kind: Schema.Literal("boolean") });

/** Answer shape where the model picks one of several labels, and only some labels are reported. */
const ClassifyAnswer = Schema.Struct({
  kind: Schema.Literal("classify"),
  labels: Schema.Record(Label, Schema.String).check(Schema.isMinProperties(MINIMUM_LABELS)),
  report: Schema.NonEmptyArray(Label),
}).check(
  Schema.makeFilter(
    ({ labels, report }) =>
      pipe(
        report,
        Arr.every((label) => Rec.has(labels, label)),
      ),
    {
      message: "every label in report must be one of labels",
    },
  ),
);

/** Answer shape where the model grades a finding, reported from an optional minimum level up. */
const SeverityAnswer = Schema.Struct({
  kind: Schema.Literal("severity"),
  minimum: Schema.optionalKey(SeveritySchema),
});

/** Any of the answer shapes a decision rule can ask the model for. */
export const RuleAnswerSchema = Schema.Union([BooleanAnswer, ClassifyAnswer, SeverityAnswer]);
