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
  Cutoff,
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
  ResolvedRule,
  RuleAnswer,
} from "./types.ts";

/** @hime5 oxlint-plugin-decision.options.data-first-arity-three Argument count at which a dual option helper taking three arguments is called data-first rather than curried. */
const DATA_FIRST_ARITY_3 = 3;

/** @hime5 oxlint-plugin-decision.options.data-first-arity Argument count at which a dual option helper taking two arguments is called data-first rather than curried. */
const DATA_FIRST_ARITY = 2;

/** @hime5 oxlint-plugin-decision.options.error-prefix Plugin name put in front of every configuration error so users see which plugin rejected their settings. */
export const PREFIX = "oxlint-plugin-decision";

/** @hime5 oxlint-plugin-decision.options.provider-separator Character between the provider and the model in a model id such as cloudflare/@cf/model. */
const PROVIDER_SEPARATOR = "/";

/** @hime5 oxlint-plugin-decision.options.one-rule Count above which rules sharing an id are reported as duplicates. */
const ONE_RULE = 1;

/** @hime5 oxlint-plugin-decision.options.defaults Plugin settings used when neither the code nor the oxlint settings give a value: failing CI, a ten-second timeout, a snippet cap and the default Cloudflare model. */
const DEFAULTS = {
  ci: "fail",
  timeoutMs: 10_000,
  maxSnippetChars: 4000,
  model: "cloudflare/@cf/cloudflare/clef-flash",
  explain: false,
} as const satisfies Required<DecisionOptions>;

const isSelector = (input: unknown): input is DecisionRule["select"] => Predicate.isFunction(input);

/** @hime5 oxlint-plugin-decision.options.rule-id-pattern Pattern a rule id must match: lowercase words joined by hyphens. */
const RULE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

export const ModelSpecSchema = Schema.Union([
  DecisionModelSchema,
  Schema.NonEmptyArray(DecisionModelSchema),
]);

/** @hime5 oxlint-plugin-decision.options.one Smallest allowed value of a timeout or snippet length setting. */
const ONE = 1;

const PositiveInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(ONE));

const RuleId = Schema.NonEmptyString.check(
  Schema.isPattern(RULE_ID, { message: "id must be lowercase words joined by hyphens" }),
);

const OptionsSchema = Schema.Struct({
  ci: Schema.optionalKey(CiBehaviorSchema),
  timeoutMs: Schema.optionalKey(PositiveInt),
  maxSnippetChars: Schema.optionalKey(PositiveInt),
  model: Schema.optionalKey(ModelSpecSchema),
  explain: Schema.optionalKey(ExplainSettingSchema),
});

const RuleSchema = Schema.Struct({
  id: RuleId,
  target: TargetSchema,
  question: Schema.NonEmptyString,
  cutoff: Cutoff,
  message: Schema.optionalKey(Schema.NonEmptyString),
  select: Schema.optionalKey(Schema.declare(isSelector)),
  location: Schema.optionalKey(Schema.Struct({ question: Schema.NonEmptyString, cutoff: Cutoff })),
  model: Schema.optionalKey(ModelSpecSchema),
  context: Schema.optionalKey(RuleContextSchema),
  answer: Schema.optionalKey(Schema.Unknown),
});

/** @hime5 oxlint-plugin-decision.options.strict Decoding setting that rejects unknown keys, so misspelled options fail instead of being ignored. */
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
  if (Predicate.isNotUndefined(rule.location) && rule.target !== "file") {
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

const resolveRule =
  (fallback: ModelSpec, providers: Readonly<Record<string, DecisionProvider>>) =>
  (rule: DecisionRule): ResolvedRule => ({
    ...rule,
    answer: answerOf(rule),
    models: pipe(
      modelIdsOf(rule.model ?? fallback),
      Arr.map((id) => resolveModel(id, providers)),
    ),
  });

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
