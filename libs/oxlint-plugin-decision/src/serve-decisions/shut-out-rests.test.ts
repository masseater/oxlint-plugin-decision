import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import { array, boolean, constant, constantFrom, nat, oneof, record } from "fast-check";

import { noAnswerReason } from "#/ask/index.ts";

import { makeShutOutRests } from "./shut-out-rests.ts";

/** @hime5 oxlint-plugin-decision.test.shut-out-rests.runs */
const RUNS = 400;

/** @hime5 oxlint-plugin-decision.test.shut-out-rests.first-seed */
const FIRST_SEED = 1;

/** @hime5 oxlint-plugin-decision.test.shut-out-rests.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [FIRST_SEED];

/** @hime5 oxlint-plugin-decision.test.shut-out-rests.start */
const START = 0;

/** @hime5 oxlint-plugin-decision.test.shut-out-rests.longest-rest-ms */
const LONGEST_REST_MS = 60_000;

/** @hime5 oxlint-plugin-decision.test.shut-out-rests.longest-gap-ms */
const LONGEST_GAP_MS = 40_000;

/** @hime5 oxlint-plugin-decision.test.shut-out-rests.longest-retry-ms */
const LONGEST_RETRY_MS = 200_000;

/** @hime5 oxlint-plugin-decision.test.shut-out-rests.most-steps */
const MOST_STEPS = 12;

/** @hime5 oxlint-plugin-decision.test.shut-out-rests.endpoints */
const ENDPOINTS: readonly string[] = ["one", "other"];

/** @hime5 oxlint-plugin-decision.test.shut-out-rests.step */
interface Step {
  readonly endpoint: string;
  readonly afterMs: number;
  readonly shutOut: boolean;
  readonly retryAfterMs?: number;
}

/** @hime5 oxlint-plugin-decision.test.shut-out-rests.timed-step */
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
      return { ...step, now, reason: `shut out ${String(index)}` };
    }),
  );
};

/** @hime5 oxlint-plugin-decision.test.shut-out-rests.asked */
const ASKED = "asked";

const isResting = ({ endpoint, now }: TimedStep, earlier: TimedStep): boolean => {
  const wanted = Option.getOrElse(
    Option.fromUndefinedOr(earlier.retryAfterMs),
    () => LONGEST_REST_MS,
  );
  const restMs = Math.min(wanted, LONGEST_REST_MS);
  return earlier.endpoint === endpoint && now < earlier.now + restMs;
};

const restedBy = (steps: readonly TimedStep[], step: TimedStep, index: number): string =>
  pipe(
    Arr.take(steps, index),
    Arr.filter(({ shutOut, endpoint }) => shutOut && endpoint === step.endpoint),
    Arr.last,
    Option.filter((earlier) => isResting(step, earlier)),
    Option.match({ onNone: () => ASKED, onSome: ({ reason }) => reason }),
  );

/** @hime5 oxlint-plugin-decision.test.shut-out-rests.states */
const STATES = {
  over: "asked at the moment a rest ends",
  cut: "asked a minute after a wait that is longer",
} as const;

/** @hime5 oxlint-plugin-decision.test.shut-out-rests.one-ms */
const ONE_MS = 1;

const statesIn = (steps: readonly Step[]): readonly string[] => {
  const all = timed(steps);
  const ended = pipe(
    all,
    Arr.filter(
      (step, index) =>
        restedBy(all, step, index) === ASKED &&
        restedBy(all, { ...step, now: step.now - ONE_MS }, index) !== ASKED,
    ),
  );
  const cut = pipe(
    ended,
    Arr.filter(({ endpoint, now }) =>
      pipe(
        all,
        Arr.some(
          ({ retryAfterMs = START, ...earlier }) =>
            earlier.endpoint === endpoint &&
            earlier.shutOut &&
            retryAfterMs > LONGEST_REST_MS &&
            earlier.now + LONGEST_REST_MS === now,
        ),
      ),
    ),
  );
  return [
    ...pipe(
      ended,
      Arr.map(() => STATES.over),
    ),
    ...pipe(
      cut,
      Arr.map(() => STATES.cut),
    ),
  ];
};

/** @hime5 oxlint-plugin-decision.test.shut-out-rests.steps-of-one-rest */
const STEPS_OF_ONE_REST = 2;

const thenAskedAfter =
  (retryAfterMs: number, afterMs: number) =>
  (steps: readonly Step[]): readonly Step[] => [
    ...Arr.take(steps, MOST_STEPS - STEPS_OF_ONE_REST),
    { endpoint: "one", afterMs: START, shutOut: true, retryAfterMs },
    { endpoint: "one", afterMs, shutOut: false },
  ];

const expectedFor = (steps: readonly Step[]): readonly string[] => {
  const all = timed(steps);
  return pipe(
    all,
    Arr.map((step, index) => restedBy(all, step, index)),
  );
};

const valueAt = (observations: readonly Observation[], checkpoint: string): unknown =>
  pipe(
    observations,
    Arr.findFirst((observation) => observation.checkpoint === checkpoint),
    Option.map(({ value }) => value),
    Option.getOrUndefined,
  );

/** @hime5 oxlint-plugin-decision.test.shut-out-rests.step-arbitrary */
const stepArbitrary = record(
  {
    endpoint: constantFrom(...ENDPOINTS),
    afterMs: oneof(nat({ max: LONGEST_GAP_MS }), constant(LONGEST_REST_MS)),
    shutOut: boolean(),
    retryAfterMs: nat({ max: LONGEST_RETRY_MS }),
  },
  { requiredKeys: ["endpoint", "afterMs", "shutOut"] },
);

oracleProperty<readonly Step[], readonly string[]>({
  id: "oxlint-plugin-decision.shut-out-rests.asked-again",
  owns: ["src/serve-decisions/shut-out-rests.ts#makeShutOutRests"],
  law: {
    statement:
      "A provider that refuses the key or says the budget is spent, and a model whose provider names a wait that is too long, is left alone for as long as it asks for and never longer than a minute, and what would have been asked meanwhile fails for the same reason. After that it is asked again.",
    authority: "libs/oxlint-plugin-decision/skills/tune-decision-rules/SKILL.md",
    limits: "Up to twelve requests to two providers.",
  },
  histories: {
    arbitrary: array(stepArbitrary, { maxLength: MOST_STEPS, size: "max" }),
    states: Rec.values(STATES),
    constructed: [
      {
        name: STATES.over,
        enters: [STATES.over],
        build: thenAskedAfter(LONGEST_GAP_MS, LONGEST_GAP_MS),
      },
      {
        name: STATES.cut,
        enters: [STATES.cut],
        build: thenAskedAfter(LONGEST_RETRY_MS, LONGEST_REST_MS),
      },
    ],
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  reached: statesIn,
  model: expectedFor,
  driver: (steps, observe) => {
    const rests = makeShutOutRests();
    const seen = pipe(
      timed(steps),
      Arr.map(({ endpoint, now, shutOut, reason, retryAfterMs }) => {
        const resting = rests.at(endpoint, now);
        if (shutOut) {
          rests.add(endpoint, now, {
            cause: { kind: "crash", message: reason },
            retryAfterMs: Option.fromUndefinedOr(retryAfterMs),
          });
        }
        return pipe(
          resting,
          Option.map((cause) => noAnswerReason({ kind: "failed", cause })),
          Option.getOrElse(() => ASKED),
        );
      }),
    );
    observe("seen", seen);
  },
  check: (_steps, observations, expected) =>
    differs("seen", "rest of the provider", valueAt(observations, "seen"), expected) ?? pass,
});
