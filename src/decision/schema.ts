import { Schema, Array as Arr, Record as Rec, pipe } from "effect";

/** @hime5 oxlint-plugin-decision.schema.none */
const NONE = 0;

/** @hime5 oxlint-plugin-decision.schema.minimum-labels */
const MINIMUM_LABELS = 2;

/** @hime5 oxlint-plugin-decision.schema.non-negative-int */
const NonNegativeInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(NONE));

/** @hime5 oxlint-plugin-decision.schema.probability */
export const Probability = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }));

/** @hime5 oxlint-plugin-decision.schema.confident */
export const CONFIDENT = 0.8;

/** @hime5 oxlint-plugin-decision.schema.cutoff */
export const Cutoff = Schema.Finite.check(
  Schema.isBetween(
    { minimum: CONFIDENT, maximum: 1 },
    { message: `cutoff must be between ${CONFIDENT} and 1` },
  ),
);

/** @hime5 oxlint-plugin-decision.schema.target */
export const TargetSchema = Schema.Enum({
  function: "function",
  call: "call",
  jsx: "jsx",
  file: "file",
} as const);

/** @hime5 oxlint-plugin-decision.schema.ci-behavior */
export const CiBehaviorSchema = Schema.Enum({
  off: "off",
  skip: "skip",
  fail: "fail",
} as const);

/** @hime5 oxlint-plugin-decision.schema.explain-setting */
export const ExplainSettingSchema = Schema.Union([
  Schema.Boolean,
  Schema.Literals(["text", "json"]),
]);

/** @hime5 oxlint-plugin-decision.schema.enclosing-kind */
export const EnclosingKindSchema = Schema.Enum({
  function: "function",
  class: "class",
  block: "block",
} as const);

/** @hime5 oxlint-plugin-decision.schema.rule-context */
export const RuleContextSchema = Schema.Union([
  Schema.Struct({ scope: Schema.Literals(["node", "file", "comment"]) }),
  Schema.Struct({
    scope: Schema.Literal("lines"),
    before: Schema.optionalKey(NonNegativeInt),
    after: Schema.optionalKey(NonNegativeInt),
  }),
  Schema.Struct({ scope: Schema.Literal("enclosing"), kind: EnclosingKindSchema }),
]);

/** @hime5 oxlint-plugin-decision.schema.severity */
export const SeveritySchema = Schema.Enum({
  info: "info",
  warn: "warn",
  error: "error",
} as const);

/** @hime5 oxlint-plugin-decision.schema.label */
const Label = Schema.NonEmptyString;

/** @hime5 oxlint-plugin-decision.schema.boolean-answer */
const BooleanAnswer = Schema.Struct({ kind: Schema.Literal("boolean") });

/** @hime5 oxlint-plugin-decision.schema.classify-answer */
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

/** @hime5 oxlint-plugin-decision.schema.severity-answer */
const SeverityAnswer = Schema.Struct({
  kind: Schema.Literal("severity"),
  minimum: Schema.optionalKey(SeveritySchema),
});

/** @hime5 oxlint-plugin-decision.schema.rule-answer */
export const RuleAnswerSchema = Schema.Union([BooleanAnswer, ClassifyAnswer, SeverityAnswer]);
