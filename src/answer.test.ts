import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, Option } from "effect";

import type { RuleAnswer } from "#/decision/index.ts";

import { TIMEOUT, callRule, lintProject, withMock } from "./fixtures.test.support.ts";
import { loggedRequests } from "./mock-typesafe.test.support.ts";
import type { MockTypesafe } from "./mock-typesafe.test.support.ts";
import { decisionLines, mockEnv } from "./oxlint.test.support.ts";
import type { Services, TestError } from "./oxlint.test.support.ts";

/**
 * Two-line file with a harmless call and a log call that prints an email and phone, so only the
 * second line can be reported.
 * @hime5 oxlint-plugin-decision.test.answer.source
 */
const SOURCE = "ok();\nconsole.log(user.email, user.phone);\n";

/**
 * Lints the sample file with the call rule switched to a given answer kind and checks the decision
 * lines it prints.
 */
const answered = (
  answer: RuleAnswer,
  expected: readonly string[],
): Effect.Effect<void, TestError, Services | MockTypesafe> =>
  Effect.gen(function* test() {
    const env = yield* mockEnv("test-key");
    const run = yield* lintProject({
      files: { "log.js": SOURCE },
      options: { rules: [{ ...callRule, answer }] },
      env,
    });
    deepStrictEqual(decisionLines(run), expected);
  });

/**
 * Checks that a classify rule reports only matches whose answer is one of the labels listed in
 * report.
 * @hime5 oxlint-plugin-decision.test.answer.classify
 */
const classify = answered(
  {
    kind: "classify",
    labels: { safe: "Logs nothing personal", leaks: "Logs personal data" },
    report: ["leaks"],
  },
  [
    "log.js:2:1: [any-call] typesafe/mock-decider answered leaks (0.99 >= 0.80): Does this call write personal data to a log? [Error/decision(any-call)]",
  ],
);

/**
 * Checks that a severity rule reports a match at warn or above by default, printing the level the
 * model chose.
 * @hime5 oxlint-plugin-decision.test.answer.severity
 */
const severity = answered({ kind: "severity" }, [
  "log.js:2:1: [any-call] typesafe/mock-decider answered error (0.99 >= 0.80): Does this call write personal data to a log? [Error/decision(any-call)]",
]);

/**
 * Checks that a severity rule with an error minimum still reports a match the model rated as error.
 * @hime5 oxlint-plugin-decision.test.answer.severity-above-error
 */
const severityAboveError = answered({ kind: "severity", minimum: "error" }, [
  "log.js:2:1: [any-call] typesafe/mock-decider answered error (0.99 >= 0.80): Does this call write personal data to a log? [Error/decision(any-call)]",
]);

/**
 * Checks that a severity rule is sent to the model as a choice question with the none, info, warn
 * and error criteria.
 * @hime5 oxlint-plugin-decision.test.answer.asks-choice
 */
const asksChoice = Effect.gen(function* test() {
  yield* severity;
  const requests = yield* loggedRequests;
  const question = Arr.head(requests).pipe(
    Option.flatMap(({ body }) => Option.fromUndefinedOr(body.questions["s0"])),
    Option.map(({ type, criteria }) => ({ type, criteria })),
  );
  deepStrictEqual(
    question,
    Option.some({
      type: "choice",
      criteria: {
        none: "No problem",
        info: "Worth noting, but not a problem",
        warn: "Likely a problem",
        error: "Clearly a problem",
      },
    }),
  );
});

layer(nodeServices, { excludeTestServices: true })("answer kinds", (it) => {
  it.effect(
    "reports a classify rule only for the labels it lists",
    () => withMock(classify),
    TIMEOUT,
  );

  it.effect(
    "reports a severity rule at or above warn by default",
    () => withMock(severity),
    TIMEOUT,
  );

  it.effect("honours a severity rule's minimum", () => withMock(severityAboveError), TIMEOUT);

  it.effect(
    "asks a severity rule as a choice between the four levels",
    () => withMock(asksChoice),
    TIMEOUT,
  );
});
