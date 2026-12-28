import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, assertInclude, deepStrictEqual } from "@effect/vitest/utils";
import { explanationsIn } from "@r_masseater/oxlint-trial/explanations";
import { placesIn } from "@r_masseater/oxlint-trial/findings";
import { lint, lintOnce, makeProject, writeFiles } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, choose, lineWith, yesIf } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, Order, Record as Rec, String as Str, pipe } from "effect";

import { defineDecisionRule } from "./index.ts";

/** @hime5 oxlint-plugin-decision.test.explain.call-rule */
const callRule = defineDecisionRule({
  id: "any-call",
  target: "call",
  question: "Does this call write personal data to a log?",
  cutoffOffset: -0.1,
});

/** @hime5 oxlint-plugin-decision.test.explain.files */
const FILES = { "log.js": "ok();\nconsole.log(user.email, user.phone);\n" };

/** @hime5 oxlint-plugin-decision.test.explain.leak */
const LEAK = ["log.js:2:1"];

const findsLogs = answering(
  ({ snippet }) => yesIf(Str.startsWith("console.log(")(snippet)),
  "mock-decider",
);

const silentByDefault = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(findsLogs);
  const run = yield* lintOnce({ files: FILES, setup: { rules: [callRule] }, env });
  assertFalse(Str.includes("explain")(run.stderr), run.stderr);
  deepStrictEqual(placesIn(run), LEAK);
});

const textFromOption = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(findsLogs);
  const setup = { explain: true, rules: [callRule] };
  const run = yield* lintOnce({ files: FILES, setup, env });
  assertInclude(
    run.stderr,
    "oxlint-plugin-decision explain: log.js:2:1 [any-call] typesafe/jev-latest (served typesafe/mock-decider) cached=no",
  );
  assertInclude(run.stderr, "  s1: yes=0.95\n    Consider only snippet");
  assertInclude(run.stderr, "  verdict: yes 0.95, cutoff 0.80, reported");
  assertInclude(run.stderr, "  verdict: yes 0.05, cutoff 0.80, not reported");
  deepStrictEqual(placesIn(run), LEAK);
});

const jsonFromEnv = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(findsLogs);
  const run = yield* lintOnce({
    files: FILES,
    setup: { rules: [callRule] },
    env: { ...env, OXLINT_DECISION_EXPLAIN: "json" },
  });
  const common = {
    file: "log.js",
    column: 1,
    rule: "any-call",
    model: "typesafe/jev-latest",
    served: "typesafe/mock-decider",
    cutoff: 0.8,
    cached: false,
  };
  deepStrictEqual(explanationsIn(run), [
    {
      ...common,
      line: 1,
      state: { chars: 4, head: "ok()" },
      questions: [
        {
          id: "s0",
          question:
            'Consider only snippet "s0" in state.snippets. Does this call write personal data to a log?',
          probabilities: { yes: 0.05 },
        },
      ],
      yes: 0.05,
      reported: false,
    },
    {
      ...common,
      line: 2,
      state: { chars: 35, head: "console.log(user.email, user.phone)" },
      questions: [
        {
          id: "s1",
          question:
            'Consider only snippet "s1" in state.snippets. Does this call write personal data to a log?',
          probabilities: { yes: 0.95 },
        },
      ],
      yes: 0.95,
      reported: true,
    },
  ]);
});

const modelPerRule = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(findsLogs);
  const run = yield* lintOnce({
    files: { "log.js": "console.log(user.email, user.phone);\n" },
    setup: {
      explain: "json",
      model: "typesafe/jev-latest",
      rules: [callRule, { ...callRule, id: "other-call" }],
    },
    rules: {
      "decision/any-call": "error",
      "decision/other-call": ["error", { model: "typesafe/jev-1.14.0" }],
    },
    env,
  });
  const models = pipe(
    explanationsIn(run),
    Arr.map(({ rule, model }) => `${rule} ${model}`),
    (all) => Arr.sort(all, Order.String),
  );
  deepStrictEqual(models, ["any-call typesafe/jev-latest", "other-call typesafe/jev-1.14.0"]);
});

const cachedOnSecondRun = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(findsLogs);
  const cwd = yield* makeProject({
    files: FILES,
    setup: { explain: "json", rules: [callRule] },
  });
  const cachedIn = lint(cwd, { env }).pipe(
    Effect.map(explanationsIn),
    Effect.map(Arr.map(({ line, cached }) => ({ line, cached }))),
  );
  const first = yield* cachedIn;
  const second = yield* cachedIn;
  deepStrictEqual(
    { first, second },
    {
      first: [
        { line: 1, cached: false },
        { line: 2, cached: false },
      ],
      second: [
        { line: 1, cached: true },
        { line: 2, cached: true },
      ],
    },
  );
});

/** @hime5 oxlint-plugin-decision.test.explain.every-question-source */
const SOURCE = "const one = 1;\nlog(one);\n";

/** @hime5 oxlint-plugin-decision.test.explain.every-question-setup */
const EVERY_QUESTION = {
  model: ["typesafe/jev-latest", "openrouter/typesafe/jev-1.16"],
  rules: [
    {
      id: "logs",
      target: "file",
      question: "Does this file log?",
      location: { question: "Select the line that logs." },
    },
    { id: "calls", target: "call", question: "Does this call log?", model: "typesafe/jev-1.16.0" },
  ],
};

const locatesLogs = answering((asked) => {
  if (asked.type === "choice") {
    return choose({ choice: lineWith(asked, "log("), probability: 0.95 });
  }
  return yesIf(Str.includes("log(")(asked.snippet));
});

const answersIn = (run: Parameters<typeof explanationsIn>[0]): unknown =>
  pipe(
    explanationsIn(run),
    Arr.map(({ rule, line, served, cached, questions }) => ({
      about: `${rule}:${String(line)}`,
      served,
      cached,
      questions: pipe(
        questions,
        Arr.map(({ id, probabilities }) => [id, probabilities] as const),
        Rec.fromEntries,
      ),
    })),
  );

/** @hime5 oxlint-plugin-decision.test.explain.of-file */
const OF_FILE = {
  about: "logs:2",
  cached: false,
  questions: { s0: { yes: 0.95 }, s0_location: { L2: 0.95 } },
};

/** @hime5 oxlint-plugin-decision.test.explain.by-each-model */
const BY_EACH_MODEL = [
  { ...OF_FILE, served: "typesafe/jev-latest" },
  { ...OF_FILE, served: "openrouter/typesafe/jev-1.16" },
];

/** @hime5 oxlint-plugin-decision.test.explain.of-call */
const OF_CALL = { served: "typesafe/jev-1.16.0", cached: false };

const everyQuestion = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(locatesLogs);
  const cwd = yield* makeProject({ files: { "a.js": SOURCE }, setup: EVERY_QUESTION });
  const explain = lint(cwd, { env: { ...env, OXLINT_DECISION_EXPLAIN: "json" } }).pipe(
    Effect.map(answersIn),
  );
  const first = yield* explain;
  deepStrictEqual(first, [
    ...BY_EACH_MODEL,
    { ...OF_CALL, about: "calls:2", questions: { s0: { yes: 0.95 } } },
  ]);
  yield* writeFiles(cwd, { "a.js": `${SOURCE}log(2);\n` });
  const second = yield* explain;
  deepStrictEqual(second, [
    ...BY_EACH_MODEL,
    { ...OF_CALL, about: "calls:2", cached: true, questions: { s0: { yes: 0.95 } } },
    { ...OF_CALL, about: "calls:3", questions: { s1: { yes: 0.95 } } },
  ]);
});

layer(nodeServices, { excludeTestServices: true })("explain mode", (it) => {
  it.effect("prints nothing extra unless it is turned on", silentByDefault);

  it.effect(
    "prints each match's question, probabilities and verdict when the option is on",
    textFromOption,
  );

  it.effect("prints JSON lines with each question the model is asked", jsonFromEnv);

  it.effect("names the model each rule was asked with", modelPerRule);

  it.effect("says when an answer came from the cache", cachedOnSecondRun);

  it.effect("shows every question of a match and whether its answers were saved", everyQuestion);
});
