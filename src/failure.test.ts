import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { Effect, String as Str } from "effect";

import {
  FAILED,
  PASSED,
  TIMEOUT,
  callRule,
  lintProject,
  outputOf,
  withMock,
} from "./fixtures.test.support.ts";
import { decisionLines, mockEnv } from "./oxlint.test.support.ts";

/** @hime5 oxlint-plugin-decision.test.failure.source File with a single personal-data log call, giving one match to ask about. */
const SOURCE = "console.log(user.email, user.phone);\n";

/** @hime5 oxlint-plugin-decision.test.failure.reason Error text the mock provider returns for a rejected key, expected in warnings and explain records. */
const REASON = "http 401: bad key";

/** @hime5 oxlint-plugin-decision.test.failure.warns-and-passes Checks that a rejected request prints its reason as a warning and lets the run pass without diagnostics. */
const warnsAndPasses = Effect.gen(function* test() {
  const env = yield* mockEnv("unauthorized");
  const run = yield* lintProject({
    files: { "log.js": SOURCE },
    options: { rules: [callRule] },
    env,
  });
  strictEqual(run.status, PASSED, outputOf(run));
  deepStrictEqual(decisionLines(run), []);
  assertInclude(run.stderr, REASON);
});

/** @hime5 oxlint-plugin-decision.test.failure.fails-in-ci Checks that a rejected request fails the run under CI when the ci option is fail. */
const failsInCi = Effect.gen(function* test() {
  const env = yield* mockEnv("unauthorized");
  const run = yield* lintProject({
    files: { "log.js": SOURCE },
    options: { ci: "fail", rules: [callRule] },
    env: { ...env, CI: "true" },
  });
  strictEqual(run.status, FAILED, outputOf(run));
  strictEqual(Str.includes(REASON)(run.stderr), false, run.stderr);
});

/** @hime5 oxlint-plugin-decision.test.failure.warns-in-ci-when-out-of-budget Checks that a spent provider budget only warns under CI instead of failing the run. */
const warnsInCiWhenOutOfBudget = Effect.gen(function* test() {
  const env = yield* mockEnv("out-of-budget");
  const run = yield* lintProject({
    files: { "log.js": SOURCE },
    options: { ci: "fail", rules: [callRule] },
    env: { ...env, CI: "true" },
  });
  strictEqual(run.status, PASSED, outputOf(run));
  deepStrictEqual(decisionLines(run), []);
  assertInclude(run.stderr, "weekly budget");
});

/** @hime5 oxlint-plugin-decision.test.failure.explains-the-failure Checks that a JSON explain record carries the error reason and marks the match as not reported. */
const explainsTheFailure = Effect.gen(function* test() {
  const env = yield* mockEnv("unauthorized");
  const run = yield* lintProject({
    files: { "log.js": SOURCE },
    options: { explain: "json", rules: [callRule] },
    env,
  });
  assertInclude(run.stderr, `"error":"${REASON}"`);
  assertInclude(run.stderr, '"reported":false');
});

layer(nodeServices, { excludeTestServices: true })("a failed decision request", (it) => {
  it.effect("warns and lets the run pass", () => withMock(warnsAndPasses), TIMEOUT);

  it.effect("fails the run in CI when ci is fail", () => withMock(failsInCi), TIMEOUT);

  it.effect(
    "only warns in CI when the provider budget is spent",
    () => withMock(warnsInCiWhenOutOfBudget),
    TIMEOUT,
  );

  it.effect("is explained with its reason", () => withMock(explainsTheFailure), TIMEOUT);
});
