import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, Option, Order, Schema, String as Str, pipe } from "effect";

import type { DecisionPluginSetup } from "#/decision/index.ts";

import { TIMEOUT, callRule, lintProject, outputOf, withMock } from "./fixtures.test.support.ts";
import {
  decisionLines,
  mockEnv,
  projectFilesFor,
  runOxlint,
  writeProject,
} from "./oxlint.test.support.ts";

/**
 * Two-line file with a harmless call and a personal-data log call, giving one reported and one
 * unreported match.
 * @hime5 oxlint-plugin-decision.test.explain.source
 */
const SOURCE = "ok();\nconsole.log(user.email, user.phone);\n";

/**
 * File holding only the personal-data log call, so each rule has exactly one match.
 * @hime5 oxlint-plugin-decision.test.explain.log-only
 */
const LOG_ONLY = "console.log(user.email, user.phone);\n";

/**
 * Line of the harmless call, and the count of decision lines a run must print.
 * @hime5 oxlint-plugin-decision.test.explain.first-line
 */
const FIRST_LINE = 1;

/**
 * Start of the snippet text the explain record must show as the state head.
 * @hime5 oxlint-plugin-decision.test.explain.head
 */
const HEAD = "console.log(user.email, user.phone)";

/**
 * Line of the personal-data log call whose explain record is inspected.
 * @hime5 oxlint-plugin-decision.test.explain.leaks-line
 */
const LEAKS_LINE = 2;

/**
 * Classify answer that reports the leaks label, used to check the explained verdict of a label
 * answer.
 * @hime5 oxlint-plugin-decision.test.explain.leaks
 */
const LEAKS = {
  kind: "classify",
  labels: { safe: "Logs nothing personal", leaks: "Logs personal data" },
  report: ["leaks"],
} as const;

/**
 * Lower bound for the duration an explain record reports.
 * @hime5 oxlint-plugin-decision.test.explain.no-time
 */
const NO_TIME = 0;

/** Schema of the probability each answer got for one question in an explain record. */
const Probabilities = Schema.Record(Schema.String, Schema.Finite);

/** Schema of one JSON explain record, used to decode what the plugin writes to stderr. */
const ExplainedLine = Schema.Struct({
  file: Schema.String,
  line: Schema.Finite,
  rule: Schema.String,
  model: Schema.String,
  cached: Schema.optionalKey(Schema.Boolean),
  durationMs: Schema.Int.check(Schema.isGreaterThanOrEqualTo(NO_TIME)),
  state: Schema.Struct({ chars: Schema.Finite, head: Schema.String }),
  questions: Schema.Array(
    Schema.Struct({ id: Schema.String, question: Schema.String, probabilities: Probabilities }),
  ),
  verdict: Schema.optionalKey(Schema.Struct({ answer: Schema.String, probability: Schema.Finite })),
  reported: Schema.Boolean,
});

/** Decoded JSON explain record for one match. */
type Explained = typeof ExplainedLine.Type;

/** Decodes one stderr line as a JSON explain record, ignoring lines that are not one. */
const decodeLine = Schema.decodeUnknownOption(Schema.fromJsonString(ExplainedLine));

/** Collects every JSON explain record in a run's stderr. */
const recordsOf = (stderr: string): readonly Explained[] =>
  pipe(
    Str.split(stderr, "\n"),
    Arr.flatMap((line) => Option.toArray(decodeLine(line))),
  );

/** Picks the explain record for a given source line, failing the test when none exists. */
const recordAt = (records: readonly Explained[], line: number): Explained =>
  Option.getOrThrow(Arr.findFirst(records, (record) => record.line === line));

/**
 * Checks that a run prints no explain output unless explain mode is on.
 * @hime5 oxlint-plugin-decision.test.explain.silent-by-default
 */
const silentByDefault = Effect.gen(function* test() {
  const env = yield* mockEnv("test-key");
  const run = yield* lintProject({
    files: { "log.js": SOURCE },
    options: { rules: [callRule] },
    env,
  });
  strictEqual(Str.includes("explain")(run.stderr), false, run.stderr);
  strictEqual(decisionLines(run).length, FIRST_LINE);
});

/**
 * Checks that the explain option prints each match's question, probabilities and verdict as text.
 * @hime5 oxlint-plugin-decision.test.explain.text-from-option
 */
const textFromOption = Effect.gen(function* test() {
  const env = yield* mockEnv("test-key");
  const run = yield* lintProject({
    files: { "log.js": SOURCE },
    options: { explain: true, rules: [callRule] },
    env,
  });
  assertInclude(
    run.stderr,
    "oxlint-plugin-decision explain: log.js:2:1 [any-call] typesafe/jev-latest (served typesafe/mock-decider) cached=no",
  );
  assertInclude(run.stderr, "  s1: yes=0.95\n    Consider only snippet");
  assertInclude(run.stderr, "  verdict: yes 0.95, cutoff 0.80, reported");
  assertInclude(run.stderr, "  verdict: yes 0.05, cutoff 0.80, not reported");
  strictEqual(decisionLines(run).length, FIRST_LINE);
});

/**
 * Checks that the environment variable turns on JSON explain records carrying the questions, state
 * head and verdict.
 * @hime5 oxlint-plugin-decision.test.explain.json-from-env
 */
const jsonFromEnv = Effect.gen(function* test() {
  const env = yield* mockEnv("test-key");
  const run = yield* lintProject({
    files: { "log.js": SOURCE },
    options: { rules: [{ ...callRule, answer: LEAKS }] },
    env: { ...env, OXLINT_DECISION_EXPLAIN: "json" },
  });
  const records = recordsOf(run.stderr);
  const { questions, state, durationMs, ...leaks } = recordAt(records, LEAKS_LINE);
  strictEqual(durationMs >= NO_TIME, true);
  deepStrictEqual(
    pipe(
      questions,
      Arr.map(({ id, probabilities }) => [id, probabilities]),
    ),
    [["s1", { leaks: 0.99 }]],
  );
  assertInclude(
    pipe(
      questions,
      Arr.map(({ question }) => question),
      Arr.join("\n"),
    ),
    "Select the label that fits best.",
  );
  assertInclude(state.head, HEAD);
  deepStrictEqual(leaks, {
    file: "log.js",
    line: LEAKS_LINE,
    rule: "any-call",
    model: "typesafe/jev-latest",
    cached: false,
    verdict: { answer: "leaks", probability: 0.99 },
    reported: true,
  });
  strictEqual(recordAt(records, FIRST_LINE).reported, false);
});

/**
 * Checks that explain records name the model each rule was asked with when a rule overrides the
 * default.
 * @hime5 oxlint-plugin-decision.test.explain.model-per-rule
 */
const modelPerRule = Effect.gen(function* test() {
  const env = yield* mockEnv("test-key");
  const run = yield* lintProject({
    files: { "log.js": LOG_ONLY },
    options: {
      explain: "json",
      model: "typesafe/jev-latest",
      rules: [callRule, { ...callRule, id: "other-call" }],
    },
    ruleOptions: { "other-call": { model: "typesafe/jev-1.2" } },
    env,
  });
  deepStrictEqual(
    pipe(
      recordsOf(run.stderr),
      Arr.map(({ rule, model }) => `${rule} ${model}`),
      (sorted) => Arr.sort(sorted, Order.String),
    ),
    ["any-call typesafe/jev-latest", "other-call typesafe/jev-1.2"],
  );
});

/**
 * Plugin setup with JSON explain mode and the call rule, written into a project that is linted
 * twice.
 * @hime5 oxlint-plugin-decision.test.explain.explain-setup
 */
const explainSetup: DecisionPluginSetup = { explain: "json", rules: [callRule] };

/**
 * Checks that explain records mark an answer as cached on the second run and not on the first.
 * @hime5 oxlint-plugin-decision.test.explain.cached-on-second-run
 */
const cachedOnSecondRun = Effect.scoped(
  Effect.gen(function* test() {
    const env = yield* mockEnv("test-key");
    const cwd = yield* writeProject({
      "log.js": SOURCE,
      ...(yield* projectFilesFor(explainSetup, {})),
    });
    const lint = runOxlint({
      cwd,
      args: ["--format", "unix", "-c", "oxlint.config.ts", "log.js"],
      env,
    });
    const first = yield* lint;
    const second = yield* lint;
    strictEqual(recordAt(recordsOf(first.stderr), LEAKS_LINE).cached, false, outputOf(first));
    strictEqual(recordAt(recordsOf(second.stderr), LEAKS_LINE).cached, true, outputOf(second));
  }),
);

layer(nodeServices, { excludeTestServices: true })("explain mode", (it) => {
  it.effect(
    "prints nothing extra unless it is turned on",
    () => withMock(silentByDefault),
    TIMEOUT,
  );

  it.effect(
    "prints each match's question, probabilities and verdict when the option is on",
    () => withMock(textFromOption),
    TIMEOUT,
  );

  it.effect(
    "prints JSON lines with each question the model is asked",
    () => withMock(jsonFromEnv),
    TIMEOUT,
  );

  it.effect("names the model each rule was asked with", () => withMock(modelPerRule), TIMEOUT);

  it.effect("says when an answer came from the cache", () => withMock(cachedOnSecondRun), TIMEOUT);
});
