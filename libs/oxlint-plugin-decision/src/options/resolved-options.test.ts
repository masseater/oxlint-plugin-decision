import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, pipe } from "effect";
import { array, constantFrom, integer, oneof, record } from "fast-check";

import { checkedRules, codeSettings, optionsFrom } from "./index.ts";

type DecisionRule = Parameters<typeof checkedRules>[0][number];

/** @hime5 oxlint-plugin-decision.test.resolved-options.runs */
const RUNS = 400;

/** @hime5 oxlint-plugin-decision.test.resolved-options.one */
const ONE = 1;

/** @hime5 oxlint-plugin-decision.test.resolved-options.none */
const NONE = 0;

/** @hime5 oxlint-plugin-decision.test.resolved-options.mostly */
const MOSTLY = 12;

/** @hime5 oxlint-plugin-decision.test.resolved-options.default-models */
const DEFAULT_MODELS: readonly string[] = ["cloudflare/@cf/cloudflare/clef-flash"];

/** @hime5 oxlint-plugin-decision.test.resolved-options.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 oxlint-plugin-decision.test.resolved-options.most-rules */
const MOST_RULES = 3;

/** @hime5 oxlint-plugin-decision.test.resolved-options.most-models */
const MOST_MODELS = 3;

/** @hime5 oxlint-plugin-decision.test.resolved-options.most-ms */
const MOST_MS = 90_000;

/** @hime5 oxlint-plugin-decision.test.resolved-options.default-timeout-ms */
const DEFAULT_TIMEOUT_MS = 10_000;

/** @hime5 oxlint-plugin-decision.test.resolved-options.default-snippet-chars */
const DEFAULT_SNIPPET_CHARS = 4000;

/** @hime5 oxlint-plugin-decision.test.resolved-options.decision-models */
const DECISION_MODELS: readonly string[] = [
  "cloudflare/@cf/cloudflare/clef-flash",
  "typesafe/jev-latest",
  "typesafe/jev-1.13.0",
  "cloudflare/@cf/cloudflare/clef-2",
  "openrouter/typesafe/jev-1.16",
  "openrouter/~google/gemini-decision-latest",
  "openrouter/perplexity/pplx-decider-v1.3:free",
];

/** @hime5 oxlint-plugin-decision.test.resolved-options.other-models */
const OTHER_MODELS: readonly string[] = [
  "cloudflare/@cf/qwen/qwen3.8-27b",
  "cloudflare/@cf/cloudflare/clef-3",
  "typesafe/gpt-4o",
  "typesafe/jev-1.13",
  "openrouter/gpt-4o",
  "openrouter/",
  "openrouter//jev",
  "openrouter/openai/",
];

/** @hime5 oxlint-plugin-decision.test.resolved-options.written */
interface Written {
  readonly timeoutMs?: number;
  readonly maxSnippetChars?: number;
  readonly model?: readonly string[];
}

/** @hime5 oxlint-plugin-decision.test.resolved-options.written-rule */
interface WrittenRule {
  readonly id: string;
  readonly model?: readonly string[];
}

/** @hime5 oxlint-plugin-decision.test.resolved-options.plan */
interface Plan {
  readonly code: Written;
  readonly settings?: Written;
  readonly rules: readonly WrittenRule[];
}

/** @hime5 oxlint-plugin-decision.test.resolved-options.expected */
interface Expected {
  readonly timeoutMs: number;
  readonly maxSnippetChars: number;
  readonly rules: readonly (readonly [id: string, models: readonly string[]])[];
}

/** @hime5 oxlint-plugin-decision.test.resolved-options.refused */
const REFUSED = "refused";

const untyped = (written: object): object => written;

const ruleOf = (rule: WrittenRule): DecisionRule => ({
  target: "call",
  question: "Is it bad?",
  ...untyped(rule),
  id: rule.id,
});

const resolvedBy = ({ code, settings, rules }: Plan): Expected => {
  const checked = checkedRules(pipe(rules, Arr.map(ruleOf)));
  const optionsFor = optionsFrom(codeSettings(untyped(code)));
  const { timeoutMs, maxSnippetChars, ruleFor } = optionsFor(settings);
  return {
    timeoutMs,
    maxSnippetChars,
    rules: pipe(
      checked,
      Arr.map((rule) => {
        const { id, models } = ruleFor(rule);
        return [
          id,
          pipe(
            models,
            Arr.map((model) => model.id),
          ),
        ];
      }),
    ),
  };
};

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

/** @hime5 oxlint-plugin-decision.test.resolved-options.model-arbitrary */
const modelArbitrary = oneof(
  { weight: MOSTLY, arbitrary: constantFrom(...DECISION_MODELS) },
  { weight: ONE, arbitrary: constantFrom(...OTHER_MODELS) },
);

/** @hime5 oxlint-plugin-decision.test.resolved-options.models-arbitrary */
const modelsArbitrary = array(modelArbitrary, { minLength: ONE, maxLength: MOST_MODELS });

/** @hime5 oxlint-plugin-decision.test.resolved-options.count-arbitrary */
const countArbitrary = integer({ min: ONE, max: MOST_MS });

/** @hime5 oxlint-plugin-decision.test.resolved-options.written-arbitrary */
const writtenArbitrary = record(
  { timeoutMs: countArbitrary, maxSnippetChars: countArbitrary, model: modelsArbitrary },
  { requiredKeys: [] },
);

/** @hime5 oxlint-plugin-decision.test.resolved-options.rule-arbitrary */
const ruleArbitrary = record(
  { id: constantFrom("one", "two", "three", "four"), model: modelsArbitrary },
  { requiredKeys: ["id"] },
);

oracleProperty<Plan, Expected | typeof REFUSED>({
  id: "oxlint-plugin-decision.resolved-options.resolved",
  owns: ["src/options/resolved-options.ts#optionsFrom"],
  law: {
    statement:
      "An option comes from the settings, else from the code, else from the documented default. The model of a rule wins over the model of the plugin, and every listed model is asked once in the listed order. A plugin without rules, two rules with one id and a model that is not a decision model are refused.",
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
        Arr.map(({ id, model }) => [id, onceEach(model ?? shared)] as const),
      ),
    };
  },
  driver: (plan, observe) => {
    const resolved = Option.liftThrowable(resolvedBy)(plan);
    observe(
      "resolved",
      Option.getOrElse(resolved, () => REFUSED),
    );
  },
  check: (_plan, observations, expected) =>
    differs("resolved", "resolved options", valueAt(observations, "resolved"), expected) ?? pass,
});
