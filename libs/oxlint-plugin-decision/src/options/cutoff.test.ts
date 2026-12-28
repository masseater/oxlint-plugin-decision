import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, pipe } from "effect";

import { cutoffOf } from "./cutoff.ts";

/** @hime5 oxlint-plugin-decision.test.cutoff.lowest */
const LOWEST = -40;

/** @hime5 oxlint-plugin-decision.test.cutoff.highest */
const HIGHEST = 10;

/** @hime5 oxlint-plugin-decision.test.cutoff.hundredths */
const HUNDREDTHS = 100;

/** @hime5 oxlint-plugin-decision.test.cutoff.base */
const BASE = 90;

const valueAt = (observations: readonly Observation[], checkpoint: string): unknown =>
  pipe(
    observations,
    Arr.findFirst((observation) => observation.checkpoint === checkpoint),
    Option.map(({ value }) => value),
    Option.getOrUndefined,
  );

oracleProperty<number, number>({
  id: "oxlint-plugin-decision.cutoff.decimal-sum",
  owns: ["src/options/cutoff.ts#cutoffOf"],
  law: {
    statement:
      "The cutoff of a rule is 0.90 plus its offset in decimals, so an answer with exactly that probability is reported.",
    authority: "libs/oxlint-plugin-decision/skills/write-decision-rules/SKILL.md",
    limits: "Offsets written with up to two decimals.",
  },
  histories: Arr.range(LOWEST, HIGHEST),
  model: (offset) => (BASE + offset) / HUNDREDTHS,
  driver: (offset, observe) => {
    observe("cutoff", cutoffOf(offset / HUNDREDTHS));
  },
  check: (_offset, observations, cutoff) =>
    differs("cutoff", "decimal sum", valueAt(observations, "cutoff"), cutoff) ?? pass,
});
