import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { findingLines, outputOf } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, replying, yes } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { CALL_RULE } from "./call-rule.test.fixture.ts";
import { defineDecisionRule } from "./index.ts";

/** @hime5 oxlint-plugin-decision.test.failure.gated-rule */
const gatedRule = defineDecisionRule({ ...CALL_RULE, env: ["DECISION_TEST_RULE_ENV"] });

/** @hime5 oxlint-plugin-decision.test.failure.files */
const FILES = { "log.js": "console.log(user.email, user.phone);\n" };

/** @hime5 oxlint-plugin-decision.test.failure.reason */
const REASON = "http 401: bad key";

const refusesTheKey = replying({ status: 401, json: { detail: { message: "bad key" } } });

const outOfBudget = replying({
  status: 403,
  json: { detail: { message: "Workspace weekly budget of $5.00 exceeded." } },
});

const runsWithEnv = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(refusesTheKey);
  const run = yield* lintOnce({
    files: FILES,
    setup: { rules: [gatedRule] },
    env: { ...env, DECISION_TEST_RULE_ENV: "1" },
  });
  assertInclude(run.stderr, REASON);
});

const keepsOtherRules = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(answering(yes));
  const setup = { rules: [gatedRule, { ...CALL_RULE, id: "other-call" }] };
  const run = yield* lintOnce({ files: FILES, setup, env });
  deepStrictEqual(
    findingLines(run),
    [
      `log.js:1:1: [other-call] typesafe/jev-latest answered yes (0.95 >= 0.80): ${CALL_RULE.question} [Error/decision(other-call)]`,
    ],
    outputOf(run),
  );
});

layer(nodeServices, { excludeTestServices: true })(
  "a rule that needs an environment variable",
  (it) => {
    it.effect("runs once the variable is set", runsWithEnv);

    it.effect("leaves the other rules running", keepsOtherRules);
  },
);

const warnsOnceAndPasses = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(refusesTheKey);
  const files = { ...FILES, "other.js": FILES["log.js"] };
  const run = yield* lintOnce({ files, setup: { rules: [CALL_RULE] }, env });
  strictEqual(run.exit, "passed", outputOf(run));
  deepStrictEqual(findingLines(run), []);
  const isAbout = Str.includes(REASON);
  const warnings = pipe(Str.split(run.stderr, "\n"), Arr.filter(isAbout));
  deepStrictEqual(
    { count: warnings.length, last: Arr.last(warnings) },
    {
      count: 2,
      last: Option.some(
        `oxlint-plugin-decision: 2 files have questions without an answer: ${REASON}`,
      ),
    },
    run.stderr,
  );
});

const stopsAsking = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(() => Effect.never);
  const files = pipe(
    ["0", "1", "2", "3", "4"],
    Arr.map((name) => [`${name}.js`, `console.log(user.email, user.phone, ${name});\n`] as const),
    Rec.fromEntries,
  );
  const run = yield* lintOnce({ files, setup: { timeoutMs: 1000, rules: [CALL_RULE] }, env });
  const { length } = yield* requests;
  deepStrictEqual({ exit: run.exit, asked: length }, { exit: "passed", asked: 2 }, outputOf(run));
  assertInclude(
    run.stderr,
    "oxlint-plugin-decision: 5 files have questions without an answer: timeout",
  );
});

const failsInCi = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(refusesTheKey);
  const setup = { ci: "fail", rules: [CALL_RULE] };
  const run = yield* lintOnce({ files: FILES, setup, env: { ...env, CI: "true" } });
  strictEqual(run.exit, "failed", outputOf(run));
  assertFalse(Str.includes(REASON)(run.stderr), run.stderr);
});

const countsByReason = Effect.fn(function* test() {
  const { env } = yield* fakeProvider((received) => {
    if (Str.includes("clef")(received.path)) {
      return replying({ status: 400, json: { errors: [{ message: "odd" }] } })(received);
    }
    return refusesTheKey(received);
  });
  const model = ["typesafe/jev-latest", "cloudflare/@cf/cloudflare/clef-flash"];
  const setup = { ci: "fail", model, rules: [CALL_RULE] };
  const files = { "log.js": "ok();\nok(1);\nok(2);\n" };
  const run = yield* lintOnce({ files, setup, env: { ...env, CI: "true" } });
  deepStrictEqual(findingLines(run), [
    "log.js:1:1: oxlint-plugin-decision: http 401: bad key; 3 questions about this file have no answer [Error/decision(any-call)]",
    "log.js:1:1: oxlint-plugin-decision: http 400: odd; 3 questions about this file have no answer [Error/decision(any-call)]",
  ]);
});

const warnsInCiWhenOutOfBudget = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(outOfBudget);
  const setup = { ci: "fail", rules: [CALL_RULE] };
  const run = yield* lintOnce({ files: FILES, setup, env: { ...env, CI: "true" } });
  strictEqual(run.exit, "passed", outputOf(run));
  deepStrictEqual(findingLines(run), []);
  assertInclude(run.stderr, "weekly budget");
});

const explainsTheFailure = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(refusesTheKey);
  const setup = { explain: "json", rules: [CALL_RULE] };
  const run = yield* lintOnce({ files: FILES, setup, env });
  assertInclude(run.stderr, `"error":"${REASON}"`);
  assertInclude(run.stderr, '"reported":false');
});

layer(nodeServices, { excludeTestServices: true })("a failed decision request", (it) => {
  it.effect("warns once for every file and lets the run pass", warnsOnceAndPasses);

  it.effect("asks nothing more after two files in a row got no answer in time", stopsAsking);

  it.effect("fails the run in CI when ci is fail", failsInCi);

  it.effect("fails the run in CI once for each reason", countsByReason);

  it.effect("only warns in CI when the provider budget is spent", warnsInCiWhenOutOfBudget);

  it.effect("is explained with its reason", explainsTheFailure);
});
