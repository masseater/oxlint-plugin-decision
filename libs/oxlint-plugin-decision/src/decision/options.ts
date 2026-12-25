import {
  Array as Arr,
  Option,
  Predicate,
  Result,
  Schema,
  String as Str,
  Record as Rec,
  pipe,
  Function as Fn,
} from "effect";

import { BOOLEAN_ANSWER, decodeRuleAnswer } from "./answer.ts";
import { DecisionModelSchema } from "./models.ts";
import type { DecisionModel } from "./models.ts";
import {
  CiBehaviorSchema,
  CutoffOffset,
  cutoffOf,
  ExplainSettingSchema,
  RuleContextSchema,
  TargetSchema,
} from "./schema.ts";
import type {
  DecisionOptions,
  DecisionProvider,
  DecisionRule,
  ModelRef,
  ModelSpec,
  ResolvedOptions,
  ResolvedLocation,
  ResolvedRule,
  RuleAnswer,
  RuleLocation,
} from "./types.ts";

/** @hime5 oxlint-plugin-decision.options.data-first-arity-three */
const DATA_FIRST_ARITY_3 = 3;

/** @hime5 oxlint-plugin-decision.options.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 oxlint-plugin-decision.options.error-prefix */
export const PREFIX = "oxlint-plugin-decision";

/** @hime5 oxlint-plugin-decision.options.provider-separator */
const PROVIDER_SEPARATOR = "/";

/** @hime5 oxlint-plugin-decision.options.one-rule */
const ONE_RULE = 1;

/** @hime5 oxlint-plugin-decision.options.defaults */
const DEFAULTS = {
  ci: CiBehaviorSchema.enums.off,
  timeoutMs: 10_000,
  maxSnippetChars: 4000,
  model: "cloudflare/@cf/cloudflare/clef-flash",
  explain: false,
} as const satisfies Required<DecisionOptions>;

const isSelector = (input: unknown): input is DecisionRule["select"] => Predicate.isFunction(input);

/** @hime5 oxlint-plugin-decision.options.rule-id-pattern */
const RULE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

/** @hime5 oxlint-plugin-decision.options.model-spec-schema */
export const ModelSpecSchema = Schema.Union([
  DecisionModelSchema,
  Schema.NonEmptyArray(DecisionModelSchema),
]);

/** @hime5 oxlint-plugin-decision.options.one */
const ONE = 1;

/** @hime5 oxlint-plugin-decision.options.positive-int */
export const PositiveInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(ONE));

/** @hime5 oxlint-plugin-decision.options.rule-id */
const RuleId = Schema.NonEmptyString.check(
  Schema.isPattern(RULE_ID, { message: "id must be lowercase words joined by hyphens" }),
);

/** @hime5 oxlint-plugin-decision.options.options-schema */
const OptionsSchema = Schema.Struct({
  ci: Schema.optionalKey(CiBehaviorSchema),
  timeoutMs: Schema.optionalKey(PositiveInt),
  maxSnippetChars: Schema.optionalKey(PositiveInt),
  model: Schema.optionalKey(ModelSpecSchema),
  explain: Schema.optionalKey(ExplainSettingSchema),
});

/** @hime5 oxlint-plugin-decision.options.env-names */
const EnvNames = Schema.NonEmptyString.pipe(Schema.Array);

/** @hime5 oxlint-plugin-decision.options.location-schema */
export const LocationSchema = Schema.Struct({
  question: Schema.NonEmptyString,
  cutoffOffset: Schema.optionalKey(CutoffOffset),
});

/** @hime5 oxlint-plugin-decision.options.rule-schema */
const RuleSchema = Schema.Struct({
  id: RuleId,
  target: TargetSchema,
  question: Schema.NonEmptyString,
  cutoffOffset: Schema.optionalKey(CutoffOffset),
  env: Schema.optionalKey(EnvNames),
  message: Schema.optionalKey(Schema.NonEmptyString),
  select: Schema.optionalKey(Schema.declare(isSelector)),
  location: Schema.optionalKey(LocationSchema),
  model: Schema.optionalKey(ModelSpecSchema),
  context: Schema.optionalKey(RuleContextSchema),
  answer: Schema.optionalKey(Schema.Unknown),
});

/** @hime5 oxlint-plugin-decision.options.strict */
export const STRICT = { onExcessProperty: "error" } as const;

const decodeOptions = Schema.decodeUnknownResult(OptionsSchema, STRICT);

const decodeRule = Schema.decodeUnknownResult(RuleSchema, STRICT);

const taggedError = Schema.TaggedError;

class OptionsError extends taggedError<OptionsError, { readonly brand: unique symbol }>()(
  "OptionsError",
  { message: Schema.String },
) {}

export const optionsError = (message: string): Error =>
  OptionsError.make({ message: `${PREFIX}: ${message}` });

export const modelIdsOf = (spec: ModelSpec): readonly DecisionModel[] =>
  Arr.dedupe(Arr.ensure(spec));

const splitModelId = (id: string): Option.Option<readonly [string, string]> => {
  const [provider, ...rest] = Str.split(id, PROVIDER_SEPARATOR);
  const model = pipe(rest, Arr.join(PROVIDER_SEPARATOR));
  return Option.liftPredicate(
    [provider, model] as const,
    ([left, right]) => Str.isNonEmpty(left) && Str.isNonEmpty(right),
  );
};

const acceptedModel = (ref: ModelRef): ModelRef => {
  const { models, name } = ref.provider;
  if (!models.test(ref.model)) {
    throw optionsError(
      `model "${ref.id}" is not a decision model that the "${name}" provider accepts`,
    );
  }
  return ref;
};

export const resolveModel: {
  (providers: Readonly<Record<string, DecisionProvider>>): (id: string) => ModelRef;
  (id: string, providers: Readonly<Record<string, DecisionProvider>>): ModelRef;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (id: string, providers: Readonly<Record<string, DecisionProvider>>): ModelRef =>
    acceptedModel(
      splitModelId(id).pipe(
        Option.flatMap(([name, model]) =>
          Option.map(Option.fromUndefinedOr(providers[name]), (provider) => ({
            id,
            provider,
            model,
          })),
        ),

        Option.getOrThrowWith(() =>
          optionsError(
            `model "${id}" must be "<provider>/<model>" with a provider from: ${pipe(Rec.keys(providers), Arr.join(", "))}`,
          ),
        ),
      ),
    ),
);

const duplicateIdOf = (rules: readonly DecisionRule[]): Option.Option<string> =>
  Arr.findFirst(
    Rec.toEntries(Arr.groupBy(rules, ({ id }) => id)),
    ([, same]) => same.length > ONE_RULE,
  ).pipe(Option.map(([id]) => id));

const answerOf = (rule: DecisionRule): RuleAnswer => {
  if (Predicate.isUndefined(rule.answer)) {
    return BOOLEAN_ANSWER;
  }
  return Result.getOrThrowWith(decodeRuleAnswer(rule.answer), (issue) =>
    optionsError(`rule "${rule.id}" has an invalid answer: ${issue}`),
  );
};

export type Decode<Value> = (input: unknown) => Result.Result<Value, Schema.SchemaError>;

export const checked: {
  (input: unknown, what: string): <Value>(decode: Decode<Value>) => Value;
  <Value>(decode: Decode<Value>, input: unknown, what: string): Value;
} = Fn.dual(
  DATA_FIRST_ARITY_3,
  <Value>(decode: Decode<Value>, input: unknown, what: string): Value =>
    Result.getOrThrowWith(decode(input), (issue) =>
      optionsError(`invalid ${what}: ${issue.message}`),
    ),
);

const checkRule = (rule: DecisionRule): DecisionRule => {
  checked(decodeRule, rule, `rule "${rule.id}"`);
  if (Predicate.isNotUndefined(rule.location) && rule.target !== TargetSchema.enums.file) {
    throw optionsError("location is supported only for file rules");
  }
  answerOf(rule);
  return rule;
};

export const checkRules = (rules: readonly DecisionRule[]): readonly DecisionRule[] => {
  if (!Arr.isReadonlyArrayNonEmpty(rules)) {
    throw optionsError("rules must list at least one rule");
  }
  Option.map(duplicateIdOf(rules), (duplicate) => {
    throw optionsError(`rule id "${duplicate}" is used more than once`);
  });
  return pipe(
    rules,
    Arr.map((rule) => checkRule(rule)),
  );
};

const resolvedLocationOf = (
  location: RuleLocation | undefined,
): { readonly location?: ResolvedLocation } =>
  Option.match(Option.fromUndefinedOr(location), {
    onNone: () => ({}),
    onSome: ({ question, cutoffOffset }) => ({
      location: { question, cutoff: cutoffOf(cutoffOffset) },
    }),
  });

const resolveRule =
  (fallback: ModelSpec, providers: Readonly<Record<string, DecisionProvider>>) =>
  ({ cutoffOffset, location, ...rule }: DecisionRule): ResolvedRule => ({
    ...rule,
    cutoff: cutoffOf(cutoffOffset),
    ...resolvedLocationOf(location),
    answer: answerOf(rule),
    models: pipe(
      modelIdsOf(rule.model ?? fallback),
      Arr.map((id) => resolveModel(id, providers)),
    ),
  });

/** @hime5 oxlint-plugin-decision.options.sources */
export interface Sources {
  readonly options: DecisionOptions;
  readonly settings?: unknown;
}

const settingsFrom = (settings: unknown): DecisionOptions => {
  if (Predicate.isUndefined(settings)) {
    return {};
  }
  return checked(decodeOptions, settings, "settings");
};

export const resolveOptions: {
  (
    rules: readonly DecisionRule[],
    providers: Readonly<Record<string, DecisionProvider>>,
  ): (sources: Sources) => ResolvedOptions;
  (
    sources: Sources,
    rules: readonly DecisionRule[],
    providers: Readonly<Record<string, DecisionProvider>>,
  ): ResolvedOptions;
} = Fn.dual(
  DATA_FIRST_ARITY_3,
  (
    { options, settings }: Sources,
    rules: readonly DecisionRule[],
    providers: Readonly<Record<string, DecisionProvider>>,
  ): ResolvedOptions => {
    const fromCode = checked(decodeOptions, options, "createDecisionPlugin options");
    const { model, ...merged } = { ...DEFAULTS, ...fromCode, ...settingsFrom(settings) };
    return {
      ci: merged.ci,
      timeoutMs: merged.timeoutMs,
      maxSnippetChars: merged.maxSnippetChars,
      explain: merged.explain,
      rules: pipe(
        checkRules(rules),
        Arr.map((rule) => resolveRule(model, providers)(rule)),
      ),
    };
  },
);
