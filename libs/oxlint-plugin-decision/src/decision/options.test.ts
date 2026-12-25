import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, pipe } from "effect";
import { array, constantFrom, integer, oneof, record } from "fast-check";

import { CLEF_MODEL, JEV_MODEL, OPENROUTER_MODEL } from "./models.ts";
import { resolveOptions } from "./options.ts";
import type { DecisionProvider, DecisionRule, ResolvedOptions } from "./types.ts";

/** @hime5 oxlint-plugin-decision.test.options.runs */
const RUNS = 400;

/** @hime5 oxlint-plugin-decision.test.options.one */
const ONE = 1;

/** @hime5 oxlint-plugin-decision.test.options.none */
const NONE = 0;

/** @hime5 oxlint-plugin-decision.test.options.mostly */
const MOSTLY = 12;

/** @hime5 oxlint-plugin-decision.test.options.default-models */
const DEFAULT_MODELS: readonly string[] = ["cloudflare/@cf/cloudflare/clef-flash"];

/** @hime5 oxlint-plugin-decision.test.options.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 oxlint-plugin-decision.test.options.most-rules */
const MOST_RULES = 3;

/** @hime5 oxlint-plugin-decision.test.options.most-models */
const MOST_MODELS = 3;

/** @hime5 oxlint-plugin-decision.test.options.most-ms */
const MOST_MS = 90_000;

/** @hime5 oxlint-plugin-decision.test.options.default-timeout-ms */
const DEFAULT_TIMEOUT_MS = 10_000;

/** @hime5 oxlint-plugin-decision.test.options.default-snippet-chars */
const DEFAULT_SNIPPET_CHARS = 4000;

/** @hime5 oxlint-plugin-decision.test.options.decision-models */
const DECISION_MODELS: readonly string[] = [
  "cloudflare/@cf/cloudflare/clef-flash",
  "typesafe/jev-latest",
  "typesafe/jev-1.3",
  "openrouter/typesafe/jev-1.16",
  "openrouter/~google/gemini-decision-latest",
  "openrouter/perplexity/pplx-decider-v1.3:free",
];

/** @hime5 oxlint-plugin-decision.test.options.other-models */
const OTHER_MODELS: readonly string[] = [
  "cloudflare/@cf/qwen/qwen3.8-27b",
  "typesafe/gpt-4o",
  "openrouter/gpt-4o",
  "openrouter/",
  "openrouter//jev",
  "openrouter/openai/",
];

/** @hime5 oxlint-plugin-decision.test.options.written */
interface Written {
  readonly timeoutMs?: number;
  readonly maxSnippetChars?: number;
  readonly model?: readonly string[];
}

/** @hime5 oxlint-plugin-decision.test.options.written-rule */
interface WrittenRule {
  readonly id: string;
  readonly model?: readonly string[];
}

/** @hime5 oxlint-plugin-decision.test.options.plan */
interface Plan {
  readonly code: Written;
  readonly settings?: Written;
  readonly rules: readonly WrittenRule[];
}

/** @hime5 oxlint-plugin-decision.test.options.expected */
interface Expected {
  readonly timeoutMs: number;
  readonly maxSnippetChars: number;
  readonly rules: readonly (readonly [id: string, models: readonly string[], answer: string])[];
}

/** @hime5 oxlint-plugin-decision.test.options.refused */
const REFUSED = "refused";

const providerOf = (name: string, models: RegExp): DecisionProvider => ({
  name,
  requiredEnv: [],
  models,
  decide: () => ({ ok: false, reason: "not asked here" }),
  decideAll: () => [],
});

/** @hime5 oxlint-plugin-decision.test.options.providers */
const providers = {
  cloudflare: providerOf("cloudflare", CLEF_MODEL),
  typesafe: providerOf("typesafe", JEV_MODEL),
  openrouter: providerOf("openrouter", OPENROUTER_MODEL),
};

const untyped = (written: object): object => written;

const ruleOf = (rule: WrittenRule): DecisionRule => ({
  target: "call",
  question: "Is it bad?",
  ...untyped(rule),
  id: rule.id,
});

const viewOf = ({ timeoutMs, maxSnippetChars, rules }: ResolvedOptions): Expected => ({
  timeoutMs,
  maxSnippetChars,
  rules: pipe(
    rules,
    Arr.map(({ id, models, answer }) => [
      id,
      pipe(
        models,
        Arr.map((model) => model.id),
      ),
      answer.kind,
    ]),
  ),
});

const idsOf = (rules: readonly WrittenRule[]): readonly string[] =>
  pipe(
    rules,
    Arr.map(({ id }) => id),
  );

const listsOtherModel = ({ code, settings = {}, rules }: Plan): boolean =>
  pipe(
    [code, settings, ...rules],
    Arr.flatMap(({ model = [] }) => model),
    Arr.some((model) => OTHER_MODELS.includes(model)),
  );

const onceEach = (names: readonly string[]): readonly string[] => [...new Set(names)];

const isRefused = (plan: Plan): boolean => {
  const ids = idsOf(plan.rules);
  return ids.length === NONE || onceEach(ids).length < ids.length || listsOtherModel(plan);
};

const valueAt = (observations: readonly Observation[], checkpoint: string): unknown =>
  pipe(
    observations,
    Arr.findFirst((observation) => observation.checkpoint === checkpoint),
    Option.map(({ value }) => value),
    Option.getOrUndefined,
  );

/** @hime5 oxlint-plugin-decision.test.options.model-arbitrary */
const modelArbitrary = oneof(
  { weight: MOSTLY, arbitrary: constantFrom(...DECISION_MODELS) },
  { weight: ONE, arbitrary: constantFrom(...OTHER_MODELS) },
);

/** @hime5 oxlint-plugin-decision.test.options.models-arbitrary */
const modelsArbitrary = array(modelArbitrary, { minLength: ONE, maxLength: MOST_MODELS });

/** @hime5 oxlint-plugin-decision.test.options.count-arbitrary */
const countArbitrary = integer({ min: ONE, max: MOST_MS });

/** @hime5 oxlint-plugin-decision.test.options.written-arbitrary */
const writtenArbitrary = record(
  { timeoutMs: countArbitrary, maxSnippetChars: countArbitrary, model: modelsArbitrary },
  { requiredKeys: [] },
);

/** @hime5 oxlint-plugin-decision.test.options.rule-arbitrary */
const ruleArbitrary = record(
  { id: constantFrom("one", "two", "three", "four"), model: modelsArbitrary },
  { requiredKeys: ["id"] },
);

oracleProperty<Plan, Expected | typeof REFUSED>({
  id: "oxlint-plugin-decision.options.resolved",
  owns: ["src/decision/options.ts#resolveOptions"],
  law: {
    statement:
      "An option comes from the settings, else from the code, else from the documented default. The model of a rule wins over the model of the plugin, every listed model is asked once in the listed order, and a rule that names no answer gets a yes or no answer. A plugin without rules, two rules with one id and a model that is not a decision model are refused.",
    authority: "libs/oxlint-plugin-decision/skills/write-decision-rules/SKILL.md",
    limits: "Up to three rules, up to three models in a list and the models listed in this file.",
  },
  histories: {
    arbitrary: record(
      {
        code: writtenArbitrary,
        settings: writtenArbitrary,
        rules: array(ruleArbitrary, { maxLength: MOST_RULES }),
      },
      { requiredKeys: ["code", "rules"] },
    ),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    if (isRefused(plan)) {
      return REFUSED;
    }
    const { code, settings = {}, rules } = plan;
    const shared = settings.model ?? code.model ?? DEFAULT_MODELS;
    return {
      timeoutMs: settings.timeoutMs ?? code.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      maxSnippetChars: settings.maxSnippetChars ?? code.maxSnippetChars ?? DEFAULT_SNIPPET_CHARS,
      rules: pipe(
        rules,
        Arr.map(({ id, model }) => [id, onceEach(model ?? shared), "boolean"] as const),
      ),
    };
  },
  driver: ({ code, settings, rules }, observe) => {
    const sources = { options: untyped(code), settings };
    const written = pipe(rules, Arr.map(ruleOf));
    const resolved = Option.liftThrowable(() => resolveOptions(sources, written, providers))();
    observe("resolved", Option.match(resolved, { onNone: () => REFUSED, onSome: viewOf }));
  },
  check: (_plan, observations, expected) =>
    differs("resolved", "resolved options", valueAt(observations, "resolved"), expected) ?? pass,
});
