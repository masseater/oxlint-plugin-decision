import type { Context, ESTree } from "@oxlint/plugins";
import { Array as Arr, Option, Predicate, Record as Rec, Schema, pipe } from "effect";

import { STRICT, allowed, checked } from "./checked.ts";
import { CutoffOffset } from "./cutoff.ts";
import { ModelSpecSchema } from "./model-spec.ts";

type Frozen<Value> = Value extends (...args: never) => unknown
  ? Value
  : Value extends object
    ? { readonly [Key in keyof Value]: Frozen<Value[Key]> }
    : Value;

/** @hime5 oxlint-plugin-decision.rule.syntax-node */
type SyntaxNode = Frozen<ESTree.Node>;

/** @hime5 oxlint-plugin-decision.rule.select-candidate */
interface SelectCandidate {
  readonly name: string | undefined;
  readonly context: Context;
}

/** @hime5 oxlint-plugin-decision.rule.select */
type Select = (node: SyntaxNode, candidate: SelectCandidate) => boolean;

/** @hime5 oxlint-plugin-decision.rule.id-pattern */
const RULE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

/** @hime5 oxlint-plugin-decision.rule.fewest-lines */
const FEWEST_LINES = 0;

/** @hime5 oxlint-plugin-decision.rule.id */
const RuleId = Schema.NonEmptyString.check(
  Schema.isPattern(RULE_ID, { message: "id must be lowercase words joined by hyphens" }),
);

/** @hime5 oxlint-plugin-decision.rule.target */
const TargetSchema = Schema.Enum({
  function: "function",
  call: "call",
  jsx: "jsx",
  statement: "statement",
  file: "file",
} as const);

/** @hime5 oxlint-plugin-decision.rule.enclosing-kind */
const EnclosingKindSchema = Schema.Enum({
  function: "function",
  class: "class",
  block: "block",
} as const);

/** @hime5 oxlint-plugin-decision.rule.source-scope */
const SOURCE_SCOPE = { node: "node", file: "file", comment: "comment" } as const;

/** @hime5 oxlint-plugin-decision.rule.line-count */
const LineCount = Schema.Int.check(Schema.isGreaterThanOrEqualTo(FEWEST_LINES));

/** @hime5 oxlint-plugin-decision.rule.context */
const RuleContextSchema = Schema.Union([
  Schema.Struct({ scope: Schema.Literal(SOURCE_SCOPE.node) }),
  Schema.Struct({ scope: Schema.Literal(SOURCE_SCOPE.file) }),
  Schema.Struct({ scope: Schema.Literal(SOURCE_SCOPE.comment) }),
  Schema.Struct({
    scope: Schema.Literal("lines"),
    before: Schema.optionalKey(LineCount),
    after: Schema.optionalKey(LineCount),
  }),
  Schema.Struct({ scope: Schema.Literal("enclosing"), kind: EnclosingKindSchema }),
]);

/** @hime5 oxlint-plugin-decision.rule.location */
const RuleLocationSchema = Schema.Struct({
  question: Schema.NonEmptyString,
  cutoffOffset: Schema.optionalKey(CutoffOffset),
});

/** @hime5 oxlint-plugin-decision.rule.rule */
const RuleSchema = Schema.Struct({
  id: RuleId,
  target: Schema.optionalKey(TargetSchema),
  letTheModelReadTheWholeFile: Schema.optionalKey(Schema.Literal(true)),
  question: Schema.NonEmptyString,
  cutoffOffset: Schema.optionalKey(CutoffOffset),
  env: Schema.NonEmptyString.pipe(Schema.Array, Schema.optionalKey),
  message: Schema.optionalKey(Schema.NonEmptyString),
  select: Schema.optionalKey(
    Schema.declare((input): input is Select => Predicate.isFunction(input), {
      expected: "a function",
    }),
  ),
  location: Schema.optionalKey(RuleLocationSchema),
  model: Schema.optionalKey(ModelSpecSchema),
  context: Schema.optionalKey(RuleContextSchema),
});

type DecisionRule = typeof RuleSchema.Type;

/** @hime5 oxlint-plugin-decision.rule.checked-rule */
export interface CheckedRule extends DecisionRule {
  readonly target: NonNullable<DecisionRule["target"]>;
  readonly context: NonNullable<DecisionRule["context"]>;
}

/** @hime5 oxlint-plugin-decision.rule.defaults */
const DEFAULTS = {
  target: TargetSchema.enums.statement,
  context: { scope: SOURCE_SCOPE.node },
} as const;

export const defineDecisionRule = <const Rule extends DecisionRule>(rule: Rule): Rule => rule;

const decodeRule = Schema.decodeUnknownResult(RuleSchema, STRICT);

const showsTheWholeFile = ({ target, context }: CheckedRule): boolean =>
  target === TargetSchema.enums.file || context.scope === SOURCE_SCOPE.file;

const looksOutsideTheFile = ({ target, context }: CheckedRule): boolean =>
  target === TargetSchema.enums.file && context.scope !== SOURCE_SCOPE.node;

const complaintAbout = (rule: CheckedRule, isAllowed: boolean): Option.Option<string> => {
  if (showsTheWholeFile(rule) && !isAllowed) {
    return Option.some(
      `rule "${rule.id}" shows the model the whole file, which needs letTheModelReadTheWholeFile: true`,
    );
  }
  return Option.liftPredicate(
    `rule "${rule.id}" asks about the whole file, which has nothing around it, so context.scope cannot be "${rule.context.scope}"`,
    () => looksOutsideTheFile(rule),
  );
};

const checkedRule = (written: DecisionRule): CheckedRule => {
  const id = pipe(
    Option.fromNullishOr(written),
    Option.map((rule) => rule.id),
    Option.getOrUndefined,
  );
  const { letTheModelReadTheWholeFile: isAllowed = false } = checked(
    decodeRule(written),
    `rule "${id}"`,
  );
  const rule = { ...DEFAULTS, ...written };
  return allowed(rule, complaintAbout(rule, isAllowed));
};

const repeatedIdOf = (rules: readonly DecisionRule[]): Option.Option<string> =>
  pipe(
    Rec.toEntries(Arr.groupBy(rules, ({ id }) => id)),
    Arr.findFirst(([, [, ...others]]) => Arr.isReadonlyArrayNonEmpty(others)),
    Option.map(([id]) => id),
  );

export const checkedRules = (rules: readonly DecisionRule[]): readonly CheckedRule[] => {
  const written = allowed(
    Option.getOrElse(Option.fromNullishOr(rules), (): readonly DecisionRule[] => []),
    Option.liftPredicate(
      "rules must list at least one rule",
      () => Predicate.isNullish(rules) || Arr.isReadonlyArrayEmpty(rules),
    ),
  );
  const all = pipe(written, Arr.map(checkedRule));
  return allowed(
    all,
    pipe(
      repeatedIdOf(all),
      Option.map((id) => `rule id "${id}" is used more than once`),
    ),
  );
};
