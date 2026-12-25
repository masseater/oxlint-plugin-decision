import { Schema, Array as Arr, Number as Num, Record as Rec, pipe } from "effect";

/** @hime5 oxlint-plugin-decision.schema.none */
const NONE = 0;

/** @hime5 oxlint-plugin-decision.schema.minimum-labels */
const MINIMUM_LABELS = 2;

/** @hime5 oxlint-plugin-decision.schema.non-negative-int */
const NonNegativeInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(NONE));

/** @hime5 oxlint-plugin-decision.schema.base-cutoff */
const BASE_CUTOFF = 0.9;

/** @hime5 oxlint-plugin-decision.schema.lowest-offset */
const LOWEST_OFFSET = -0.4;

/** @hime5 oxlint-plugin-decision.schema.highest-offset */
const HIGHEST_OFFSET = 0.1;

/** @hime5 oxlint-plugin-decision.schema.cutoff-offset */
export const CutoffOffset = Schema.Finite.check(
  Schema.isBetween(
    { minimum: LOWEST_OFFSET, maximum: HIGHEST_OFFSET },
    {
      message: `cutoffOffset must be between ${LOWEST_OFFSET} and ${HIGHEST_OFFSET}, which keeps the cutoff from ${BASE_CUTOFF} between 0.5 and 1`,
    },
  ),
);

/** @hime5 oxlint-plugin-decision.schema.no-offset */
const NO_OFFSET = 0;

/** @hime5 oxlint-plugin-decision.schema.cutoff-decimals */
const CUTOFF_DECIMALS = 10;

export const cutoffOf = (offset: number | undefined): number =>
  Num.round(BASE_CUTOFF + (offset ?? NO_OFFSET), CUTOFF_DECIMALS);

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
