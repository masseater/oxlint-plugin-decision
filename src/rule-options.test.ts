import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, Order, String as Str, pipe } from "effect";

import type { DecisionRule } from "#/decision/index.ts";

import {
  PASSED,
  TIMEOUT,
  callRule,
  lintProject,
  modelOf,
  outputOf,
  withMock,
} from "./fixtures.test.support.ts";
import { loggedRequests } from "./mock-typesafe.test.support.ts";
import { decisionLines, mockEnv } from "./oxlint.test.support.ts";

/**
 * Source of the linted file: one call that logs personal fields, which every call rule in these
 * cases decides on.
 * @hime5 oxlint-plugin-decision.test.rule-options.log-line
 */
const LOG_LINE = "console.log(user.email, user.phone);\n";

/**
 * Second call rule with its own id, so its model can be set apart from the plugin's model.
 * @hime5 oxlint-plugin-decision.test.rule-options.other-rule
 */
const otherRule: DecisionRule = { ...callRule, id: "other-call" };

/**
 * Checks that a model set in the oxlint rule options overrides the model of that one rule while the
 * other rules keep the plugin's model.
 * @hime5 oxlint-plugin-decision.test.rule-options.per-rule-model
 */
const perRuleModel = Effect.gen(function* test() {
  const env = yield* mockEnv("test-key");
  const run = yield* lintProject({
    files: { "log.js": LOG_LINE },
    options: {
      model: "typesafe/jev-latest",
      rules: [callRule, { ...otherRule, model: "typesafe/jev-1.3" }],
    },
    ruleOptions: { "other-call": { model: "typesafe/jev-1.2" } },
    env,
  });
  const requests = yield* loggedRequests;
  deepStrictEqual(
    pipe(
      requests,
      Arr.map((request) => modelOf(request)),
      (sorted) => Arr.sort(sorted, Order.String),
    ),
    ["jev-1.2", "jev-latest"],
  );
  deepStrictEqual(
    pipe(
      decisionLines(run),
      Arr.map((line) => Str.replace(/ answered.*/u, "")(line)),
      (sorted) => Arr.sort(sorted, Order.String),
    ),
    [
      "log.js:1:1: [any-call] typesafe/mock-decider",
      "log.js:1:1: [other-call] typesafe/mock-second",
    ],
  );
});

/**
 * Checks that linting fails with a message when the rule options name a model that is not a
 * decision model.
 * @hime5 oxlint-plugin-decision.test.rule-options.bad-rule-options
 */
const badRuleOptions = Effect.gen(function* test() {
  const env = yield* mockEnv("test-key");
  const run = yield* lintProject({
    files: { "log.js": LOG_LINE },
    options: { rules: [callRule] },
    ruleOptions: { "any-call": { model: "nowhere" } },
    env,
    format: "default",
  });
  strictEqual(run.status === PASSED, false, outputOf(run));
  assertInclude(outputOf(run), "model must be a decision model");
});

layer(nodeServices)("rule options in the oxlint config", (it) => {
  it.effect(
    "override one rule's model and keep the others on the plugin model",
    () => withMock(perRuleModel),
    TIMEOUT,
  );

  it.effect("reject an invalid rule option", () => withMock(badRuleOptions), TIMEOUT);
});
