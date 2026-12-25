import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, pipe } from "effect";
import { integer } from "fast-check";

import { backstopOf } from "./call-worker.ts";

/** @hime5 oxlint-plugin-decision.test.call-worker.runs */
const RUNS = 200;

/** @hime5 oxlint-plugin-decision.test.call-worker.first-seed */
const FIRST_SEED = 1;

/** @hime5 oxlint-plugin-decision.test.call-worker.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [FIRST_SEED];

/** @hime5 oxlint-plugin-decision.test.call-worker.timeouts */
const TIMEOUTS = { min: 1, max: 3_600_000 };

const valueAt = (observations: readonly Observation[], checkpoint: string): unknown =>
  pipe(
    observations,
    Arr.findFirst((observation) => observation.checkpoint === checkpoint),
    Option.map(({ value }) => value),
    Option.getOrUndefined,
  );

oracleProperty<number, boolean>({
  id: "oxlint-plugin-decision.call-worker.backstop",
  owns: ["src/call-worker.ts#backstopOf"],
  law: {
    statement:
      "The requests of a file may take the whole timeoutMs: the lint waits longer than that for the worker that sends them.",
    authority: "libs/oxlint-plugin-decision/skills/write-decision-rules/SKILL.md",
    limits: "Up to an hour for a file.",
  },
  histories: { arbitrary: integer(TIMEOUTS), runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: () => true,
  driver: (timeoutMs, observe) => {
    observe("waits longer", backstopOf(timeoutMs) > timeoutMs);
  },
  check: (_timeoutMs, observations, expected) =>
    differs("waits longer", "whole time", valueAt(observations, "waits longer"), expected) ?? pass,
});
