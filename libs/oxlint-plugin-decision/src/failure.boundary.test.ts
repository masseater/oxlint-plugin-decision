import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { findingLines, outputOf } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, replying, yes } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, Record as Rec, String as Str, pipe } from "effect";

import { CALL_RULE } from "./call-rule.test.fixture.ts";
import { defineDecisionRule } from "./index.ts";

/** @hime5 oxlint-plugin-decision.test.failure.gated-rule */
const gatedRule = defineDecisionRule({ ...CALL_RULE, env: ["DECISION_TEST_RULE_ENV"] });

/** @hime5 oxlint-plugin-decision.test.failure.files */
const FILES = { "log.js": "console.log(user.email, user.phone);\n" };

/** @hime5 oxlint-plugin-decision.test.failure.clef */
const CLEF = "cloudflare/@cf/cloudflare/clef-flash";

/** @hime5 oxlint-plugin-decision.test.failure.reason */
const REASON = "http 401: bad key";

/** @hime5 oxlint-plugin-decision.test.failure.passes */
const PASSES =
  "oxlint-plugin-decision: the decision model did not answer about some code, so it passes";

const refusesTheKey = replying({ status: 401, json: { detail: { message: "bad key" } } });

/** @hime5 oxlint-plugin-decision.test.failure.spent */
const SPENT = [
  { status: 402, message: "Payment required" },
  { status: 403, message: "Workspace weekly budget of $5.00 exceeded." },
  { status: 403, message: "Key limit exceeded (monthly limit)." },
  { status: 429, message: "you have used up your daily free allocation" },
] as const;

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
  const warnings = pipe(
    Str.split(run.stderr, "\n"),
    Arr.filter(isAbout),
    Arr.map((line) => Str.replace(/ \(first in \S+\.js\)$/u, "")(line)),
  );
  deepStrictEqual(warnings, [`${PASSES}: ${REASON}`], run.stderr);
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
  assertInclude(run.stderr, `${PASSES}: timeout`);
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
  const model = ["typesafe/jev-latest", CLEF];
  const setup = { ci: "fail", model, rules: [CALL_RULE] };
  const files = { "log.js": "ok();\nok(1);\nok(2);\n" };
  const run = yield* lintOnce({ files, setup, env: { ...env, CI: "true" } });
  deepStrictEqual(findingLines(run), [
    "log.js:1:1: oxlint-plugin-decision: http 401: bad key; 3 questions about this file have no answer [Error/decision(any-call)]",
    "log.js:1:1: oxlint-plugin-decision: http 400: odd; 3 questions about this file have no answer [Error/decision(any-call)]",
  ]);
});

const warnsInCiWhenSpent = Effect.fn(function* test({ status, message }: (typeof SPENT)[number]) {
  const { env, requests } = yield* fakeProvider(
    replying({ status, json: { detail: { message } } }),
  );
  const setup = { ci: "fail", rules: [CALL_RULE] };
  const files = { ...FILES, "other.js": "send(user);\n" };
  const run = yield* lintOnce({ files, setup, env: { ...env, CI: "true" } });
  const { length } = yield* requests;
  deepStrictEqual({ exit: run.exit, asked: length }, { exit: "passed", asked: 1 }, outputOf(run));
  deepStrictEqual(findingLines(run), []);
  assertInclude(run.stderr, message);
});

/** @hime5 oxlint-plugin-decision.test.failure.request-ids */
const REQUEST_IDS: Readonly<Record<string, string>> = {
  "one()": "6f1d2c0a-9d0e-4c5b-8a77-0a1b2c3d4e5f",
  "two()": "0B5E7A11-3C2D-4E6F-9A8B-7C6D5E4F3A2B",
  "ten()": "c3a9f8e2-1b2c-4d3e-8f4a-5b6c7d8e9f0a",
};

const crashOf = (snippet: string): string => `AiError: failed (${String(REQUEST_IDS[snippet])})`;

const crashesEachTime: ReturnType<typeof answering> = (received) => {
  const message = pipe(
    received.asked,
    Arr.map(({ snippet }) => crashOf(snippet)),
    Arr.join(", "),
  );
  return replying({ status: 400, json: { errors: [{ message }] } })(received);
};

const failManyRequests = Effect.fn(function* failManyRequests(
  ci: string,
  variables: Readonly<Record<string, string>>,
) {
  const { env, requests } = yield* fakeProvider(crashesEachTime);
  const run = yield* lintOnce({
    files: { "log.js": "one();\ntwo();\nten();\n" },
    setup: { ci, model: CLEF, rules: [CALL_RULE] },
    env: { ...env, ...variables },
  });
  const { length } = yield* requests;
  strictEqual(length, Rec.size(REQUEST_IDS));
  return run;
});

const warnsOnceForManyRequests = Effect.fn(function* test() {
  const { stderr } = yield* failManyRequests("skip", {});
  const [before, ...warnings] = Str.split(PASSES)(stderr);
  deepStrictEqual({ before, warnings: warnings.length }, { before: "", warnings: 1 }, stderr);
  assertInclude(stderr, `${PASSES}: http 400: ${crashOf("one()")} (first in `);
});

const countsManyRequests = Effect.fn(function* test() {
  const run = yield* failManyRequests("fail", { CI: "true" });
  deepStrictEqual(findingLines(run), [
    `log.js:1:1: oxlint-plugin-decision: http 400: ${crashOf("one()")}; 3 questions about this file have no answer [Error/decision(any-call)]`,
  ]);
});

const explainsTheFailure = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(refusesTheKey);
  const setup = { explain: "json", rules: [CALL_RULE] };
  const run = yield* lintOnce({ files: FILES, setup, env });
  assertInclude(run.stderr, `"error":"${REASON}"`);
  assertInclude(run.stderr, '"reported":false');
});

layer(nodeServices, { excludeTestServices: true })("a failed decision request", (it) => {
  it.effect("warns once for all files and lets the run pass", warnsOnceAndPasses);

  it.effect("asks nothing more after two files in a row got no answer in time", stopsAsking);

  it.effect("fails the run in CI when ci is fail", failsInCi);

  it.effect("fails the run in CI once for each reason", countsByReason);

  it.effect.each(SPENT)("only warns in CI when http $status says $message", warnsInCiWhenSpent);

  it.effect("warns once when each message names its own request", warnsOnceForManyRequests);

  it.effect("fails the run in CI once when each message names its own request", countsManyRequests);

  it.effect("is explained with its reason", explainsTheFailure);
});
