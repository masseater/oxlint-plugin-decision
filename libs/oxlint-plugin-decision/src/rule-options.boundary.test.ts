import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, notDeepStrictEqual } from "@effect/vitest/utils";
import { findingLines, outputOf } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { yes, answering } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, Order, String as Str, pipe } from "effect";

import { defineDecisionRule } from "./index.ts";

/** @hime5 oxlint-plugin-decision.test.rule-options.call-rule */
const callRule = defineDecisionRule({
  id: "any-call",
  target: "call",
  question: "Does this call write personal data to a log?",
  cutoffOffset: -0.1,
});

/** @hime5 oxlint-plugin-decision.test.rule-options.files */
const FILES = { "log.js": "console.log(user.email, user.phone);\n" };

const perRuleModel = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(answering(yes));
  const run = yield* lintOnce({
    files: FILES,
    setup: {
      model: "typesafe/jev-latest",
      rules: [callRule, { ...callRule, id: "other-call", model: "typesafe/jev-1.13.0" }],
    },
    rules: {
      "decision/any-call": "error",
      "decision/other-call": ["error", { model: "typesafe/jev-1.14.0" }],
    },
    env,
  });
  const received = yield* requests;
  const models = pipe(
    received,
    Arr.map(({ model }) => model),
    (all) => Arr.sort(all, Order.String),
  );
  deepStrictEqual(models, ["jev-1.14.0", "jev-latest"]);
  const reported = pipe(
    findingLines(run),
    Arr.map((line) => Str.replace(/ answered.*/u, "")(line)),
    (all) => Arr.sort(all, Order.String),
  );
  deepStrictEqual(reported, [
    "log.js:1:1: [any-call] typesafe/jev-latest",
    "log.js:1:1: [other-call] typesafe/jev-1.14.0",
  ]);
});

const keepsTheModel = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(answering(yes));
  yield* lintOnce({
    files: FILES,
    setup: { rules: [{ ...callRule, model: "typesafe/jev-1.13.0" }] },
    rules: { "decision/any-call": ["error", {}] },
    env,
  });
  const received = yield* requests;
  deepStrictEqual(
    pipe(
      received,
      Arr.map(({ model }) => model),
    ),
    ["jev-1.13.0"],
  );
});

const badRuleOptions = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(answering(yes));
  const run = yield* lintOnce({
    files: FILES,
    setup: { rules: [callRule] },
    rules: { "decision/any-call": ["error", { model: "nowhere" }] },
    env,
    format: "default",
  });
  notDeepStrictEqual(run.exit, "passed", outputOf(run));
  assertInclude(
    outputOf(run),
    'invalid options for rule "any-call": model must be a decision model',
  );
});

layer(nodeServices, { excludeTestServices: true })("rule options in the oxlint config", (it) => {
  it.effect("override one rule's model and keep the others on the plugin model", perRuleModel);

  it.effect("keep the rule's own model when they name none", keepsTheModel);

  it.effect("reject an invalid rule option", badRuleOptions);
});
