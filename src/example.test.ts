import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, FileSystem, Option, Path, String as Str, pipe } from "effect";

import {
  FAILED,
  PASSED,
  TIMEOUT,
  lintExample,
  modelOf,
  outputOf,
  withMock,
} from "./fixtures.test.support.ts";
import { loggedRequests } from "./mock-typesafe.test.support.ts";
import {
  cacheDirOf,
  decisionLines,
  diagnosticsOf,
  firstSpan,
  mockEnv,
  packageRoot,
  removeCache,
} from "./oxlint.test.support.ts";
import type { TestError } from "./oxlint.test.support.ts";

/**
 * Request count after the first run of the example project and a second run served from the cache.
 * @hime5 oxlint-plugin-decision.test.example.two
 */
const TWO = 2;

/**
 * Request count after malformed cache entries force the example project to be asked again.
 * @hime5 oxlint-plugin-decision.test.example.four
 */
const FOUR = 4;

/**
 * Line of the example's function signature, where a function rule's underline must sit.
 * @hime5 oxlint-plugin-decision.test.example.signature-line
 */
const SIGNATURE_LINE = 3;

/**
 * Line of the example's personal-data log call, where a call rule's underline must sit.
 * @hime5 oxlint-plugin-decision.test.example.call-line
 */
const CALL_LINE = 5;

/**
 * Rules of the example project, each of which must appear in the report of the failing fixture.
 * @hime5 oxlint-plugin-decision.test.example.rule-ids
 */
const RULE_IDS = ["no-pii-in-logs", "name-matches-behavior", "no-prompt-injection"] as const;

/**
 * Function signature in the example fixture, whose length the function diagnostic must underline.
 * @hime5 oxlint-plugin-decision.test.example.signature
 */
const SIGNATURE = "async function getUser(id) {";

/**
 * Logging expression in the example fixture, whose whole length the call diagnostic must underline.
 * @hime5 oxlint-plugin-decision.test.example.pii-call
 */
const PII_CALL = 'console.log("loaded", user.email, user.phone)';

/**
 * Diagnostic expected for the personal-data log call in the example's failing fixture.
 * @hime5 oxlint-plugin-decision.test.example.pii-line
 */
const PII_LINE =
  "fixtures/example/fail.js:5:3: [no-pii-in-logs] typesafe/mock-decider answered yes (0.95 >= 0.80): Does this call write personal data, such as an email or phone number, to a log or console? [Error/team(no-pii-in-logs)]";

/**
 * Lints the example project once with a cleared cache and a mock key, handing back the root,
 * environment and run.
 * @hime5 oxlint-plugin-decision.test.example.first-run
 */
const firstRun = Effect.gen(function* run() {
  const root = yield* packageRoot;
  yield* removeCache(root);
  const env = yield* mockEnv("test-key");
  return { root, env, run: yield* lintExample(env, "unix") };
});

/**
 * Checks that the example reports every rule the model answered yes to and only in the failing
 * fixture.
 * @hime5 oxlint-plugin-decision.test.example.reports-yes
 */
const reportsYes = Effect.gen(function* test() {
  const { run } = yield* firstRun;
  strictEqual(run.status, FAILED, outputOf(run));
  assertInclude(pipe(decisionLines(run), Arr.join("\n")), PII_LINE);
  deepStrictEqual(
    pipe(
      RULE_IDS,
      Arr.filter((id) => !Str.includes(`[${id}]`)(run.stdout)),
    ),
    [],
  );
  deepStrictEqual(
    pipe(
      decisionLines(run),
      Arr.filter((line) => !Str.startsWith("fixtures/example/fail.js")(line)),
    ),
    [],
  );
});

/**
 * Checks that the example sends one request per file with the bearer key and the default model.
 * @hime5 oxlint-plugin-decision.test.example.one-request-per-file
 */
const oneRequestPerFile = Effect.gen(function* test() {
  yield* firstRun;
  const requests = yield* loggedRequests;
  deepStrictEqual(
    pipe(
      requests,
      Arr.map(({ authorization }) => authorization),
    ),
    ["Bearer test-key", "Bearer test-key"],
  );
  deepStrictEqual(
    pipe(
      requests,
      Arr.map((request) => modelOf(request)),
    ),
    ["jev-latest", "jev-latest"],
  );
});

/**
 * Overwrites every cached answer of a package with an empty object, so the next run must ask again.
 */
const corruptCache = (
  root: string,
): Effect.Effect<void, TestError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* corrupt() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const dir = yield* cacheDirOf(root);
    const entries = yield* fs.readDirectory(dir);
    yield* Effect.all(
      pipe(
        entries,
        Arr.map((entry) => fs.writeFileString(path.join(dir, entry), "{}")),
      ),
      { concurrency: 1 },
    );
  });

/**
 * Checks that a second run is answered from the cache and that malformed cache entries are asked
 * again with the same result.
 * @hime5 oxlint-plugin-decision.test.example.caches-answers
 */
const cachesAnswers = Effect.gen(function* test() {
  const { root, env, run } = yield* firstRun;
  const cached = yield* lintExample(env, "unix");
  strictEqual((yield* loggedRequests).length, TWO);
  deepStrictEqual(decisionLines(cached), decisionLines(run));
  yield* corruptCache(root);
  const reasked = yield* lintExample(env, "unix");
  strictEqual((yield* loggedRequests).length, FOUR);
  deepStrictEqual(decisionLines(reasked), decisionLines(run));
});

/** Finds the underline length of the first diagnostic span on a given line, if one is there. */
const lengthOnLine = (
  spans: readonly { readonly line: number; readonly length: number }[],
  line: number,
): Option.Option<number> =>
  Arr.findFirst(spans, (span) => span.line === line).pipe(Option.map(({ length }) => length));

/**
 * Checks that a function is underlined across its signature and a call across its whole expression.
 * @hime5 oxlint-plugin-decision.test.example.underlines
 */
const underlines = Effect.gen(function* test() {
  const { env } = yield* firstRun;
  const run = yield* lintExample(env, "json");
  const diagnostics = yield* diagnosticsOf(run);
  const spans = pipe(
    diagnostics,
    Arr.map((diagnostic) => firstSpan(diagnostic)),
  );
  deepStrictEqual(
    [lengthOnLine(spans, SIGNATURE_LINE), lengthOnLine(spans, CALL_LINE)],
    [Option.some(SIGNATURE.length), Option.some(PII_CALL.length)],
  );
});

/**
 * Checks that the example run fails under CI when the decision API key is missing.
 * @hime5 oxlint-plugin-decision.test.example.fails-in-ci
 */
const failsInCi = Effect.gen(function* test() {
  const run = yield* lintExample({ CI: "1" }, "default");
  strictEqual(run.status === PASSED, false);
  assertInclude(outputOf(run), "TYPESAFE_API_KEY is not set");
});

/**
 * Checks that outside CI a missing key prints a warning, skips the models and passes.
 * @hime5 oxlint-plugin-decision.test.example.skips-outside-ci
 */
const skipsOutsideCi = Effect.gen(function* test() {
  const run = yield* lintExample({}, "unix");
  strictEqual(run.status, PASSED, outputOf(run));
  assertInclude(run.stderr, "TYPESAFE_API_KEY is not set, skipping typesafe models");
  deepStrictEqual(decisionLines(run), []);
});

layer(nodeServices, { excludeTestServices: true })("the example project", (it) => {
  it.effect("reports each rule the model answered yes to", () => withMock(reportsYes), TIMEOUT);

  it.effect(
    "sends one request per file with the key and default model",
    () => withMock(oneRequestPerFile),
    TIMEOUT,
  );

  it.effect(
    "answers a second run from the cache and re-asks a malformed entry",
    () => withMock(cachesAnswers),
    TIMEOUT,
  );

  it.effect(
    "underlines a function's signature and a call's whole expression",
    () => withMock(underlines),
    TIMEOUT,
  );

  it.effect("fails the run by default when the key is missing under CI", () => failsInCi, TIMEOUT);

  it.effect("warns and skips when the key is missing outside CI", () => skipsOutsideCi, TIMEOUT);
});
