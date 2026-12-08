import { Schema, Array as Arr, Record as Rec, pipe } from "effect";

/** @hime5 oxlint-plugin-decision.schema.none Lowest count of context lines a rule may ask for around a finding. */
const NONE = 0;

/** @hime5 oxlint-plugin-decision.schema.minimum-labels Fewest labels a classify answer needs, since one label cannot classify anything. */
const MINIMUM_LABELS = 2;

const NonNegativeInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(NONE));

export const Probability = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }));

/** @hime5 oxlint-plugin-decision.schema.confident Lowest score cutoff allowed, so a finding is only reported when the model is fairly sure. */
export const CONFIDENT = 0.8;

export const Cutoff = Schema.Finite.check(
  Schema.isBetween(
    { minimum: CONFIDENT, maximum: 1 },
    { message: `cutoff must be between ${CONFIDENT} and 1` },
  ),
);

export const TargetSchema = Schema.Literals(["function", "call", "jsx", "file"]);

export const CiBehaviorSchema = Schema.Literals(["skip", "fail"]);

export const ExplainSettingSchema = Schema.Union([
  Schema.Boolean,
  Schema.Literals(["text", "json"]),
]);

export const EnclosingKindSchema = Schema.Literals(["function", "class", "block"]);

export const RuleContextSchema = Schema.Union([
  Schema.Struct({ scope: Schema.Literals(["node", "file", "comment"]) }),
  Schema.Struct({
    scope: Schema.Literal("lines"),
    before: Schema.optionalKey(NonNegativeInt),
    after: Schema.optionalKey(NonNegativeInt),
  }),
  Schema.Struct({ scope: Schema.Literal("enclosing"), kind: EnclosingKindSchema }),
]);

export const SeveritySchema = Schema.Literals(["info", "warn", "error"]);

const Label = Schema.NonEmptyString;

const BooleanAnswer = Schema.Struct({ kind: Schema.Literal("boolean") });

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

const SeverityAnswer = Schema.Struct({
  kind: Schema.Literal("severity"),
  minimum: Schema.optionalKey(SeveritySchema),
});

export const RuleAnswerSchema = Schema.Union([BooleanAnswer, ClassifyAnswer, SeverityAnswer]);
