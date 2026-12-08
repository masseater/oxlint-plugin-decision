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

/** @hime5 oxlint-plugin-decision.test.answer.source */
const SOURCE = "ok();\nconsole.log(user.email, user.phone);\n";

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

/** @hime5 oxlint-plugin-decision.test.answer.classify */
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

/** @hime5 oxlint-plugin-decision.test.answer.severity */
const severity = answered({ kind: "severity" }, [
  "log.js:2:1: [any-call] typesafe/mock-decider answered error (0.99 >= 0.80): Does this call write personal data to a log? [Error/decision(any-call)]",
]);

/** @hime5 oxlint-plugin-decision.test.answer.severity-above-error */
const severityAboveError = answered({ kind: "severity", minimum: "error" }, [
  "log.js:2:1: [any-call] typesafe/mock-decider answered error (0.99 >= 0.80): Does this call write personal data to a log? [Error/decision(any-call)]",
]);

/** @hime5 oxlint-plugin-decision.test.answer.asks-choice */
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
