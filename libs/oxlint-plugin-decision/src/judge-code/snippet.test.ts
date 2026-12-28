import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, pipe } from "effect";
import { array, constantFrom, integer, record } from "fast-check";

import { truncateSnippet } from "./snippet.ts";

/** @hime5 oxlint-plugin-decision.test.snippet.runs */
const RUNS = 400;

/** @hime5 oxlint-plugin-decision.test.snippet.first-seed */
const FIRST_SEED = 1;

/** @hime5 oxlint-plugin-decision.test.snippet.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [FIRST_SEED];

/** @hime5 oxlint-plugin-decision.test.snippet.most-characters */
const MOST_CHARACTERS = 24;

/** @hime5 oxlint-plugin-decision.test.snippet.limits */
const LIMITS = { min: 1, max: 20 };

/** @hime5 oxlint-plugin-decision.test.snippet.characters */
const CHARACTERS: readonly string[] = ["a", "é", "漢", "\n", "😀"];

/** @hime5 oxlint-plugin-decision.test.snippet.long-snippet */
interface LongSnippet {
  readonly characters: readonly string[];
  readonly maxChars: number;
}

const textOf = ({ characters }: LongSnippet): string => pipe(characters, Arr.join(""));

const wholeCharactersIn = ({ characters, maxChars }: LongSnippet): string => {
  let kept = "";
  for (const character of characters) {
    if (kept.length + character.length > maxChars) {
      return `${kept}/* ...truncated */`;
    }
    kept += character;
  }
  return kept;
};

const valueAt = (observations: readonly Observation[], checkpoint: string): unknown =>
  pipe(
    observations,
    Arr.findFirst((observation) => observation.checkpoint === checkpoint),
    Option.map(({ value }) => value),
    Option.getOrUndefined,
  );

/** @hime5 oxlint-plugin-decision.test.snippet.snippet-arbitrary */
const snippetArbitrary = record({
  characters: array(constantFrom(...CHARACTERS), { maxLength: MOST_CHARACTERS, size: "max" }),
  maxChars: integer(LIMITS),
});

oracleProperty<LongSnippet, string>({
  id: "oxlint-plugin-decision.snippet.truncated-snippet",
  owns: ["src/judge-code/snippet.ts#truncateSnippet"],
  law: {
    statement:
      "A snippet longer than maxSnippetChars is sent up to that length, never with half a character, and ends with a mark. Any other snippet is sent as it is.",
    authority: "libs/oxlint-plugin-decision/skills/write-decision-rules/SKILL.md",
    limits: "Characters of one or two UTF-16 code units.",
  },
  histories: {
    arbitrary: snippetArbitrary,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: wholeCharactersIn,
  driver: (plan, observe) => {
    observe("sent", truncateSnippet(textOf(plan), plan.maxChars));
  },
  check: (_plan, observations, expected) =>
    differs("sent", "whole characters", valueAt(observations, "sent"), expected) ?? pass,
});
