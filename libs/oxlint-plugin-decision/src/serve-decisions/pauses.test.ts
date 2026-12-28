import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, pipe } from "effect";
import { array, boolean, constantFrom, nat, record } from "fast-check";

import { noAnswerReason } from "#/ask/index.ts";

import { makePauses } from "./pauses.ts";

/** @hime5 oxlint-plugin-decision.test.pauses.runs */
const RUNS = 400;

/** @hime5 oxlint-plugin-decision.test.pauses.first-seed */
const FIRST_SEED = 1;

/** @hime5 oxlint-plugin-decision.test.pauses.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [FIRST_SEED];

/** @hime5 oxlint-plugin-decision.test.pauses.start */
const START = 0;

/** @hime5 oxlint-plugin-decision.test.pauses.longest-pause-ms */
const LONGEST_PAUSE_MS = 60_000;

/** @hime5 oxlint-plugin-decision.test.pauses.longest-gap-ms */
const LONGEST_GAP_MS = 40_000;

/** @hime5 oxlint-plugin-decision.test.pauses.longest-retry-ms */
const LONGEST_RETRY_MS = 200_000;

/** @hime5 oxlint-plugin-decision.test.pauses.most-steps */
const MOST_STEPS = 12;

/** @hime5 oxlint-plugin-decision.test.pauses.endpoints */
const ENDPOINTS: readonly string[] = ["one", "other"];

/** @hime5 oxlint-plugin-decision.test.pauses.step */
interface Step {
  readonly endpoint: string;
  readonly afterMs: number;
  readonly refused: boolean;
  readonly retryAfterMs?: number;
}

/** @hime5 oxlint-plugin-decision.test.pauses.timed-step */
interface TimedStep extends Step {
  readonly now: number;
  readonly reason: string;
}

const timed = (steps: readonly Step[]): readonly TimedStep[] => {
  let now = START;
  return pipe(
    steps,
    Arr.map((step, index) => {
      now += step.afterMs;
      return { ...step, now, reason: `refused ${String(index)}` };
    }),
  );
};

const isPausing = ({ endpoint, now }: TimedStep, earlier: TimedStep): boolean => {
  const wanted = Option.getOrElse(
    Option.fromUndefinedOr(earlier.retryAfterMs),
    () => LONGEST_PAUSE_MS,
  );
  const pauseMs = Math.min(wanted, LONGEST_PAUSE_MS);
  return earlier.endpoint === endpoint && now < earlier.now + pauseMs;
};

const pausedBy = (steps: readonly TimedStep[], step: TimedStep, index: number): string =>
  pipe(
    Arr.take(steps, index),
    Arr.filter(({ refused, endpoint }) => refused && endpoint === step.endpoint),
    Arr.last,
    Option.filter((earlier) => isPausing(step, earlier)),
    Option.match({ onNone: () => "asked", onSome: ({ reason }) => reason }),
  );

const expectedFor = (steps: readonly Step[]): readonly string[] => {
  const all = timed(steps);
  return pipe(
    all,
    Arr.map((step, index) => pausedBy(all, step, index)),
  );
};

const valueAt = (observations: readonly Observation[], checkpoint: string): unknown =>
  pipe(
    observations,
    Arr.findFirst((observation) => observation.checkpoint === checkpoint),
    Option.map(({ value }) => value),
    Option.getOrUndefined,
  );

/** @hime5 oxlint-plugin-decision.test.pauses.step-arbitrary */
const stepArbitrary = record(
  {
    endpoint: constantFrom(...ENDPOINTS),
    afterMs: nat({ max: LONGEST_GAP_MS }),
    refused: boolean(),
    retryAfterMs: nat({ max: LONGEST_RETRY_MS }),
  },
  { requiredKeys: ["endpoint", "afterMs", "refused"] },
);

oracleProperty<readonly Step[], readonly string[]>({
  id: "oxlint-plugin-decision.pauses.asked-again",
  owns: ["src/serve-decisions/pauses.ts#makePauses"],
  law: {
    statement:
      "A provider that refuses every request is left alone for as long as it asks for and never longer than a minute, and what would have been asked meanwhile fails for the same reason. After that it is asked again.",
    authority: "libs/oxlint-plugin-decision/skills/tune-decision-rules/SKILL.md",
    limits: "Up to twelve requests to two providers.",
  },
  histories: {
    arbitrary: array(stepArbitrary, { maxLength: MOST_STEPS, size: "max" }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: expectedFor,
  driver: (steps, observe) => {
    const pauses = makePauses();
    const seen = pipe(
      timed(steps),
      Arr.map(({ endpoint, now, refused, reason, retryAfterMs }) => {
        const paused = pauses.at(endpoint, now);
        if (refused) {
          pauses.add(endpoint, now, {
            cause: { kind: "crash", message: reason },
            retryAfterMs: Option.fromUndefinedOr(retryAfterMs),
          });
        }
        return pipe(
          paused,
          Option.map((cause) => noAnswerReason({ kind: "resting", cause })),
          Option.getOrElse(() => "asked"),
        );
      }),
    );
    observe("seen", seen);
  },
  check: (_steps, observations, expected) =>
    differs("seen", "pause of the provider", valueAt(observations, "seen"), expected) ?? pass,
});
