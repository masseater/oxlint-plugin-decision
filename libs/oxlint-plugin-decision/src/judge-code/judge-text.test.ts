import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Config, Number as Num, Option, pipe } from "effect";
import { constantFrom, double, integer, record, string } from "fast-check";

import type { DecisionProvider } from "#/decision/index.ts";

import { judgeTextWith } from "./judge-text.ts";
import type { JudgeTextInput } from "./judge-text.ts";

/** @hime5 oxlint-plugin-decision.test.judge-text-input.runs */
const RUNS = 400;

/** @hime5 oxlint-plugin-decision.test.judge-text-input.first-seed */
const FIRST_SEED = 1;

/** @hime5 oxlint-plugin-decision.test.judge-text-input.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [FIRST_SEED];

/** @hime5 oxlint-plugin-decision.test.judge-text-input.offsets */
const OFFSETS = { min: -1, max: 1, noNaN: true };

/** @hime5 oxlint-plugin-decision.test.judge-text-input.allowed-offsets */
const ALLOWED_OFFSETS = { minimum: -0.4, maximum: 0.1 };

/** @hime5 oxlint-plugin-decision.test.judge-text-input.timeouts */
const TIMEOUTS = { min: -5, max: 5 };

/** @hime5 oxlint-plugin-decision.test.judge-text-input.no-time */
const NO_TIME = 0;

/** @hime5 oxlint-plugin-decision.test.judge-text-input.models */
const MODELS: readonly string[] = ["typesafe/jev-latest", "typesafe/gpt-4o", "nowhere/jev-latest"];

/** @hime5 oxlint-plugin-decision.test.judge-text-input.plan */
interface Plan {
  readonly question: string;
  readonly cutoffOffset?: number;
  readonly lineOffset?: number;
  readonly timeoutMs: number;
  readonly model: string;
}

/** @hime5 oxlint-plugin-decision.test.judge-text-input.typesafe */
const typesafe: DecisionProvider = {
  name: "typesafe",
  requiredEnv: ["OXLINT_PLUGIN_DECISION_TEST_KEY"],
  models: /^jev-[\w.]+$/u,
  endpoint: Config.succeed("https://decisions.test"),
};

const isAllowed = (offset: number | undefined): boolean =>
  Option.fromUndefinedOr(offset).pipe(
    Option.getOrElse(() => NO_TIME),
    Num.between(ALLOWED_OFFSETS),
  );

const inputOf = ({
  question,
  cutoffOffset,
  lineOffset,
  timeoutMs,
  model,
}: Plan): JudgeTextInput => ({
  rule: {
    id: "note",
    question,
    ...Option.match(Option.fromUndefinedOr(cutoffOffset), {
      onNone: () => ({}),
      onSome: (offset) => ({ cutoffOffset: offset }),
    }),
    ...Option.match(Option.fromUndefinedOr(lineOffset), {
      onNone: () => ({}),
      onSome: (offset) => ({ location: { question: "Which line?", cutoffOffset: offset } }),
    }),
  },
  text: "A note.",
  model,
  timeoutMs,
});

const outcomeOf = (plan: Plan): string => {
  try {
    return judgeTextWith({ typesafe })(inputOf(plan)).status;
  } catch {
    return "refused";
  }
};

const valueAt = (observations: readonly Observation[], checkpoint: string): unknown =>
  pipe(
    observations,
    Arr.findFirst((observation) => observation.checkpoint === checkpoint),
    Option.map(({ value }) => value),
    Option.getOrUndefined,
  );

oracleProperty<Plan, string>({
  id: "oxlint-plugin-decision.judge-text.input",
  owns: ["src/judge-code/judge-text.ts#judgeTextWith"],
  law: {
    statement:
      "judgeText throws on an input that a lint rule would refuse as well: an empty question, a cutoffOffset outside -0.4 to 0.1, a time that is not positive, or a model that is no decision model.",
    authority: "libs/oxlint-plugin-decision/skills/judge-text-with-decision-rules/SKILL.md",
    limits: "A provider without credentials, so that nothing is sent.",
  },
  histories: {
    arbitrary: record(
      {
        question: string(),
        cutoffOffset: double(OFFSETS),
        lineOffset: double(OFFSETS),
        timeoutMs: integer(TIMEOUTS),
        model: constantFrom(...MODELS),
      },
      { requiredKeys: ["question", "timeoutMs", "model"] },
    ),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: ({ question, cutoffOffset, lineOffset, timeoutMs, model }) => {
    const accepted =
      question.length > NO_TIME &&
      timeoutMs > NO_TIME &&
      model === "typesafe/jev-latest" &&
      isAllowed(cutoffOffset) &&
      isAllowed(lineOffset);
    return Option.match(Option.liftPredicate(accepted, Boolean), {
      onNone: () => "refused",
      onSome: () => "unknown",
    });
  },
  driver: (plan, observe) => {
    observe("outcome", outcomeOf(plan));
  },
  check: (_plan, observations, expected) =>
    differs("outcome", "accepted input", valueAt(observations, "outcome"), expected) ?? pass,
});
