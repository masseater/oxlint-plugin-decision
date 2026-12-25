import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, pipe } from "effect";
import { integer } from "fast-check";

import { cutoffOf } from "./schema.ts";

/** @hime5 oxlint-plugin-decision.test.schema.runs */
const RUNS = 200;

/** @hime5 oxlint-plugin-decision.test.schema.first-seed */
const FIRST_SEED = 1;

/** @hime5 oxlint-plugin-decision.test.schema.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [FIRST_SEED];

/** @hime5 oxlint-plugin-decision.test.schema.offsets */
const OFFSETS = { min: -40, max: 10 };

/** @hime5 oxlint-plugin-decision.test.schema.hundredths */
const HUNDREDTHS = 100;

/** @hime5 oxlint-plugin-decision.test.schema.base */
const BASE = 90;

const valueAt = (observations: readonly Observation[], checkpoint: string): unknown =>
  pipe(
    observations,
    Arr.findFirst((observation) => observation.checkpoint === checkpoint),
    Option.map(({ value }) => value),
    Option.getOrUndefined,
  );

oracleProperty<number, number>({
  id: "oxlint-plugin-decision.schema.cutoff",
  owns: ["src/decision/schema.ts#cutoffOf"],
  law: {
    statement:
      "The cutoff of a rule is 0.90 plus its offset in decimals, so an answer with exactly that probability is reported.",
    authority: "libs/oxlint-plugin-decision/skills/write-decision-rules/SKILL.md",
    limits: "Offsets written with up to two decimals.",
  },
  histories: { arbitrary: integer(OFFSETS), runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (offset) => (BASE + offset) / HUNDREDTHS,
  driver: (offset, observe) => {
    observe("cutoff", cutoffOf(offset / HUNDREDTHS));
  },
  check: (_offset, observations, cutoff) =>
    differs("cutoff", "decimal sum", valueAt(observations, "cutoff"), cutoff) ?? pass,
});
