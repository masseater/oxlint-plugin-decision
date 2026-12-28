import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { findingLines } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, choose, lineWith, yes } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, Option, Order, String as Str, pipe } from "effect";

import { FILE_RULE, LOG_CALL, SOURCE } from "./file-rule.test.fixture.ts";
import { LOG_RULE } from "./log-rule.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.cutoffs.cases */
const CASES = [
  { id: "default-missed", offset: {}, score: 0.89, answered: "", line: "1:1" },
  { id: "default-reached", offset: {}, score: 0.9, answered: "0.90 >= 0.90", line: "4:2" },
  { id: "highest-missed", offset: { cutoffOffset: 0.1 }, score: 0.99, answered: "", line: "1:1" },
  {
    id: "highest-reached",
    offset: { cutoffOffset: 0.1 },
    score: 1,
    answered: "1.00 >= 1.00",
    line: "4:2",
  },
  { id: "lowest-missed", offset: { cutoffOffset: -0.4 }, score: 0.49, answered: "", line: "1:1" },
  {
    id: "lowest-reached",
    offset: { cutoffOffset: -0.4 },
    score: 0.5,
    answered: "0.50 >= 0.50",
    line: "4:2",
  },
] as const;

const scoreFor = (instructions: string): number => {
  const { score } = Option.getOrThrow(
    Arr.findFirst(CASES, ({ id }) => Str.includes(id)(instructions)),
  );
  return score;
};

const reportsFromTheCutoff = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(
    answering(({ instructions }) => ({ type: "noul", noul: scoreFor(instructions) })),
  );
  const rules = pipe(
    CASES,
    Arr.map(({ id, offset }) => ({ ...LOG_RULE, ...offset, id, question: `Is it ${id}?` })),
  );
  const run = yield* lintOnce({ files: { "a.js": "log(1);\n" }, setup: { rules }, env });
  deepStrictEqual(
    pipe(findingLines(run), (lines) => Arr.sort(lines, Order.String)),
    pipe(
      CASES,
      Arr.filter(({ answered }) => Str.isNonEmpty(answered)),
      Arr.map(
        ({ id, answered }) =>
          `a.js:1:1: [${id}] typesafe/jev-latest answered yes (${answered}): Is it ${id}? [Error/decision(${id})]`,
      ),
    ),
  );
});

const locatesFromTheCutoff = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(
    answering((asked) => {
      if (asked.type === "choice") {
        const probability = scoreFor(asked.instructions);
        return choose({ choice: lineWith(asked, LOG_CALL), probability });
      }
      return yes();
    }),
  );
  const rules = pipe(
    CASES,
    Arr.map(({ id, offset }) => ({
      ...FILE_RULE,
      id,
      location: { question: `Is it ${id}?`, ...offset },
    })),
  );
  const run = yield* lintOnce({ files: { "a.js": SOURCE }, setup: { rules }, env });
  deepStrictEqual(
    pipe(
      findingLines(run),
      Arr.map((line) => pipe(Str.split(line, "]"), Arr.headNonEmpty)),
      (lines) => Arr.sort(lines, Order.String),
    ),
    pipe(
      CASES,
      Arr.map(({ id, line }) => `a.js:${line}: [${id}`),
      (lines) => Arr.sort(lines, Order.String),
    ),
  );
});

layer(nodeServices, { excludeTestServices: true })("the cutoff", (it) => {
  it.effect(
    "is 0.9 moved by the offset, and an answer that equals it is reported",
    reportsFromTheCutoff,
  );

  it.effect("of a location decides whether its line is reported", locatesFromTheCutoff);
});
