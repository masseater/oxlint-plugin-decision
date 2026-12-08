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

/**
 * Argument count at which a dual option helper taking three arguments is called data-first rather
 * than curried.
 * @hime5 oxlint-plugin-decision.options.data-first-arity-three
 */
const DATA_FIRST_ARITY_3 = 3;

/**
 * Argument count at which a dual option helper taking two arguments is called data-first rather
 * than curried.
 * @hime5 oxlint-plugin-decision.options.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Plugin name put in front of every configuration error so users see which plugin rejected their
 * settings.
 * @hime5 oxlint-plugin-decision.options.error-prefix
 */
export const PREFIX = "oxlint-plugin-decision";

/**
 * Character between the provider and the model in a model id such as cloudflare/@cf/model.
 * @hime5 oxlint-plugin-decision.options.provider-separator
 */
const PROVIDER_SEPARATOR = "/";

/**
 * Count above which rules sharing an id are reported as duplicates.
 * @hime5 oxlint-plugin-decision.options.one-rule
 */
const ONE_RULE = 1;

/**
 * Plugin settings used when neither the code nor the oxlint settings give a value: failing CI, a
 * ten-second timeout, a snippet cap and the default Cloudflare model.
 * @hime5 oxlint-plugin-decision.options.defaults
 */
const DEFAULTS = {
  ci: "fail",
  timeoutMs: 10_000,
  maxSnippetChars: 4000,
  model: "cloudflare/@cf/cloudflare/clef-flash",
  explain: false,
} as const satisfies Required<DecisionOptions>;

/** Recognizes a rule's select hook, which picks the nodes a rule asks about. */
const isSelector = (input: unknown): input is DecisionRule["select"] => Predicate.isFunction(input);

/**
 * Pattern a rule id must match: lowercase words joined by hyphens.
 * @hime5 oxlint-plugin-decision.options.rule-id-pattern
 */
const RULE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

/** Accepts one decision model or a non-empty list of them, the latter asking several models. */
export const ModelSpecSchema = Schema.Union([
  DecisionModelSchema,
  Schema.NonEmptyArray(DecisionModelSchema),
]);

/**
 * Smallest allowed value of a timeout or snippet length setting.
 * @hime5 oxlint-plugin-decision.options.one
 */
const ONE = 1;

/** Whole number of at least one, used for timeouts and snippet lengths. */
const PositiveInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(ONE));

/** Validates a rule id and explains the required lowercase hyphenated form when it fails. */
const RuleId = Schema.NonEmptyString.check(
  Schema.isPattern(RULE_ID, { message: "id must be lowercase words joined by hyphens" }),
);

/** Shape of the plugin settings that code or oxlint settings may give, each one optional. */
const OptionsSchema = Schema.Struct({
  ci: Schema.optionalKey(CiBehaviorSchema),
  timeoutMs: Schema.optionalKey(PositiveInt),
  maxSnippetChars: Schema.optionalKey(PositiveInt),
  model: Schema.optionalKey(ModelSpecSchema),
  explain: Schema.optionalKey(ExplainSettingSchema),
});

/**
 * Shape a decision rule must have: id, target, question and cutoff, plus optional message,
 * selector, location, model, context and answer.
 */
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

/**
 * Decoding setting that rejects unknown keys, so misspelled options fail instead of being ignored.
 * @hime5 oxlint-plugin-decision.options.strict
 */
export const STRICT = { onExcessProperty: "error" } as const;

/** Validates plugin settings strictly against their schema. */
const decodeOptions = Schema.decodeUnknownResult(OptionsSchema, STRICT);

/** Validates a rule strictly against its schema. */
const decodeRule = Schema.decodeUnknownResult(RuleSchema, STRICT);

/** Constructor of tagged error classes, aliased so the error class can extend it. */
const taggedError = Schema.TaggedError;

class OptionsError extends taggedError<OptionsError, { readonly brand: unique symbol }>()(
  "OptionsError",
  { message: Schema.String },
) {}

/**
 * Builds the configuration error thrown for invalid settings or rules, prefixed with the plugin
 * name.
 */
export const optionsError = (message: string): Error =>
  OptionsError.make({ message: `${PREFIX}: ${message}` });

/** Lists the distinct model ids of a spec given as one id or several. */
export const modelIdsOf = (spec: ModelSpec): readonly DecisionModel[] =>
  Arr.dedupe(Arr.ensure(spec));

/** Splits a model id at its first slash into provider and model, when both parts are present. */
const splitModelId = (id: string): Option.Option<readonly [string, string]> => {
  const [provider, ...rest] = Str.split(id, PROVIDER_SEPARATOR);
  const model = pipe(rest, Arr.join(PROVIDER_SEPARATOR));
  return Option.liftPredicate(
    [provider, model] as const,
    ([left, right]) => Str.isNonEmpty(left) && Str.isNonEmpty(right),
  );
};

/** Fails when the provider does not accept the named model as a decision model. */
const acceptedModel = (ref: ModelRef): ModelRef => {
  const { models, name } = ref.provider;
  if (!models.test(ref.model)) {
    throw optionsError(
      `model "${ref.id}" is not a decision model that the "${name}" provider accepts`,
    );
  }
  return ref;
};

/**
 * Turns a provider-qualified model id into a reference to its provider and model, failing for
 * unknown providers or malformed ids.
 */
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

/** Finds the first rule id that more than one rule uses. */
const duplicateIdOf = (rules: readonly DecisionRule[]): Option.Option<string> =>
  Arr.findFirst(
    Rec.toEntries(Arr.groupBy(rules, ({ id }) => id)),
    ([, same]) => same.length > ONE_RULE,
  ).pipe(Option.map(([id]) => id));

/**
 * Answer format a rule expects, defaulting to yes or no and failing when the rule's custom answer
 * is invalid.
 */
const answerOf = (rule: DecisionRule): RuleAnswer => {
  if (Predicate.isUndefined(rule.answer)) {
    return BOOLEAN_ANSWER;
  }
  return Result.getOrThrowWith(decodeRuleAnswer(rule.answer), (issue) =>
    optionsError(`rule "${rule.id}" has an invalid answer: ${issue}`),
  );
};

/** Function that validates unknown input into a value or a schema error. */
export type Decode<Value> = (input: unknown) => Result.Result<Value, Schema.SchemaError>;

/** Runs a decoder and throws a configuration error naming what was being checked when it fails. */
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

/**
 * Validates one rule, allowing a location question only on file rules and checking its answer
 * format.
 */
const checkRule = (rule: DecisionRule): DecisionRule => {
  checked(decodeRule, rule, `rule "${rule.id}"`);
  if (Predicate.isNotUndefined(rule.location) && rule.target !== "file") {
    throw optionsError("location is supported only for file rules");
  }
  answerOf(rule);
  return rule;
};

/** Validates the rule list: it must be non-empty, with unique ids and every rule well formed. */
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

/**
 * Completes a rule with its answer format and the models it asks, falling back to the plugin model.
 */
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

/** Where plugin settings come from: the options passed in code and the optional oxlint settings. */
export interface Sources {
  readonly options: DecisionOptions;
  readonly settings?: unknown;
}

/** Validated plugin settings from the oxlint configuration, or none when it gives no settings. */
const settingsFrom = (settings: unknown): DecisionOptions => {
  if (Predicate.isUndefined(settings)) {
    return {};
  }
  return checked(decodeOptions, settings, "settings");
};

/**
 * Merges defaults, code options and oxlint settings and resolves every rule into what the plugin
 * runs.
 */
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
