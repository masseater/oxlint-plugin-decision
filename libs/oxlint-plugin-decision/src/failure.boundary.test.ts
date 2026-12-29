import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { findingLines, outputOf } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, inTurn, replying, yes } from "@r_masseater/oxlint-trial/replies";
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

/** @hime5 oxlint-plugin-decision.test.failure.fails */
const FAILS =
  "oxlint-plugin-decision: the decision model did not answer about some code, so the run fails: ";

/** @hime5 oxlint-plugin-decision.test.failure.jev-passes */
const JEV_PASSES = `${PASSES}: typesafe/jev-latest`;

/** @hime5 oxlint-plugin-decision.test.failure.unlocated */
const UNLOCATED =
  "oxlint-plugin-decision: the decision model did not answer where a violation is, so it is reported where the code starts";

/** @hime5 oxlint-plugin-decision.test.failure.log-finding */
const LOG_FINDING = `log.js:1:1: [any-call] typesafe/jev-latest answered yes (0.95 >= 0.80): ${CALL_RULE.question} [Error/decision(any-call)]`;

const refusesTheKey = replying({ status: 401, json: { detail: { message: "bad key" } } });

/** @hime5 oxlint-plugin-decision.test.failure.spent */
const SPENT = [
  { status: 402, message: "Payment required" },
  { status: 403, message: "Workspace weekly budget of $5.00 exceeded." },
  { status: 403, message: "Key limit exceeded (monthly limit)." },
  { status: 403, message: "Insufficient balance; add money to your gateway or use BYOK" },
  { status: 429, message: "you have used up your daily free allocation" },
  { status: 429, message: "Spending limit exceeded" },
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
    Arr.map((line) => Str.replace(/ \(first in (?:log|other)\.js\)$/u, "")(line)),
  );
  deepStrictEqual(warnings, [`${JEV_PASSES}: ${REASON}`], run.stderr);
});

const stopsAsking = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(() => Effect.never);
  const files = pipe(
    ["0", "1", "2", "3", "4"],
    Arr.map((name) => [`${name}.js`, FILES["log.js"]] as const),
    Rec.fromEntries,
  );
  const run = yield* lintOnce({ files, setup: { timeoutMs: 5000, rules: [CALL_RULE] }, env });
  const { length } = yield* requests;
  deepStrictEqual({ exit: run.exit, asked: length }, { exit: "passed", asked: 2 }, outputOf(run));
  assertInclude(run.stderr, `${JEV_PASSES}: timeout`);
});

/** @hime5 oxlint-plugin-decision.test.failure.no-answers */
const NO_ANSWERS = [
  { name: "refuses the key", provider: fakeProvider(refusesTheKey), reason: REASON },
  {
    name: "forbids the request",
    provider: fakeProvider(replying({ status: 403, json: { detail: { message: "forbidden" } } })),
    reason: "http 403: forbidden",
  },
  {
    name: "names a limit in a reply that no budget causes",
    provider: fakeProvider(
      replying({ status: 400, json: { detail: { message: "Key limit exceeded." } } }),
    ),
    reason: "http 400: Key limit exceeded.",
  },
  {
    name: "never answers",
    provider: fakeProvider(() => Effect.never),
    reason: "timeout",
  },
  {
    name: "cannot be reached",
    provider: Effect.scoped(fakeProvider(answering(yes))),
    reason: "ECONNREFUSED",
  },
] as const;

const failsInCi = Effect.fn(function* test({ provider, reason }: (typeof NO_ANSWERS)[number]) {
  const { env } = yield* provider;
  const run = yield* lintOnce({
    files: FILES,
    setup: { ci: "fail", timeoutMs: 5000, rules: [CALL_RULE] },
    rules: { "decision/any-call": "warn" },
    env: { ...env, CI: "true" },
  });
  const [finding = "", ...others] = findingLines(run);
  deepStrictEqual({ exit: run.exit, others }, { exit: "failed", others: [] }, outputOf(run));
  assertInclude(finding, `${reason}; 1 questions about this file have no answer`);
  const [before, ...warnings] = Str.split(FAILS)(run.stderr);
  deepStrictEqual({ before, warnings: warnings.length }, { before: "", warnings: 1 }, run.stderr);
  assertInclude(run.stderr, `${reason} (first in log.js)`);
});

/** @hime5 oxlint-plugin-decision.test.failure.hidden */
const HIDDEN = [
  {
    name: "a comment on the first match",
    source: "// oxlint-disable-next-line decision/any-call\nlog(1);\nlog(2);\n",
    reply: refusesTheKey,
    said: `${FAILS}typesafe/jev-latest: ${REASON}`,
  },
  {
    name: "--quiet",
    source: "log(1);\n",
    flags: ["--quiet"],
    reply: refusesTheKey,
    said: `${FAILS}typesafe/jev-latest: ${REASON}`,
  },
  {
    name: "--quiet when the key is missing",
    source: "log(1);\n",
    flags: ["--quiet"],
    env: { TYPESAFE_API_KEY: "" },
    reply: answering(yes),
    said: `${FAILS}TYPESAFE_API_KEY is not set`,
  },
  {
    name: "a comment on the violation that is not located",
    source: "// oxlint-disable-next-line decision/any-call\nlog(\n  1,\n);\n",
    reply: answering(({ type }) => {
      if (type === "choice") {
        return { type: "refusal" };
      }
      return yes();
    }),
    said: "oxlint-plugin-decision: the decision model did not answer where a violation is, so the run fails: typesafe/jev-latest: refused to answer",
  },
] as const;

const saysWhatIsHidden = Effect.fn(function* test({
  source,
  reply,
  said,
  ...how
}: Readonly<
  Pick<Parameters<typeof lintOnce>[0], "flags"> & {
    readonly name: string;
    readonly source: string;
    readonly reply: ReturnType<typeof answering>;
    readonly said: string;
    readonly env?: Readonly<Record<string, string>>;
  }
>) {
  const { env } = yield* fakeProvider(reply);
  const run = yield* lintOnce({
    ...how,
    files: { "log.js": source },
    setup: { ci: "fail", rules: [{ ...CALL_RULE, location: { question: "Which line?" } }] },
    rules: { "decision/any-call": "warn" },
    env: { ...env, ...how.env, CI: "true" },
  });
  deepStrictEqual(
    { exit: run.exit, findings: findingLines(run), stderr: run.stderr },
    { exit: "failed", findings: [], stderr: `${said} (first in log.js)\n` },
    outputOf(run),
  );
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
    "log.js:1:1: oxlint-plugin-decision: typesafe/jev-latest: http 401: bad key; 3 questions about this file have no answer [Error/decision(any-call)]",
    `log.js:1:1: oxlint-plugin-decision: ${CLEF}: http 400: odd; 3 questions about this file have no answer [Error/decision(any-call)]`,
  ]);
});

const failsOnBothQuestions = Effect.fn(function* failsOnBothQuestions(
  ci: string,
  variables: Readonly<Record<string, string>>,
) {
  const { env } = yield* fakeProvider(
    answering(({ type, snippet }) => {
      if (type === "choice" || Str.startsWith("one(")(snippet)) {
        return { type: "refusal" };
      }
      return yes();
    }),
  );
  return yield* lintOnce({
    files: { "log.js": "one(\n  1,\n);\ntwo(\n  2,\n);\n" },
    setup: { ci, rules: [{ ...CALL_RULE, location: { question: "Which line?" } }] },
    env: { ...env, ...variables },
  });
});

const tellsTheKindsApart = Effect.fn(function* test() {
  const inCi = yield* failsOnBothQuestions("fail", { CI: "true" });
  const outside = yield* failsOnBothQuestions("skip", {});
  const [finding = "", ...failures] = findingLines(inCi);
  assertInclude(finding, "log.js:4:1: [any-call]");
  deepStrictEqual(failures, [
    "log.js:1:1: oxlint-plugin-decision: typesafe/jev-latest: refused to answer; 1 questions about this file have no answer [Error/decision(any-call)]",
    "log.js:4:1: oxlint-plugin-decision: typesafe/jev-latest: refused to answer while locating [any-call]; the finding is reported where the code starts [Error/decision(any-call)]",
  ]);
  strictEqual(
    outside.stderr,
    `${JEV_PASSES}: refused to answer (first in log.js)\n${UNLOCATED}: typesafe/jev-latest: refused to answer (first in log.js)\n`,
  );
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

/** @hime5 oxlint-plugin-decision.test.failure.spending-settles */
const SPENDING_SETTLES = {
  status: 402,
  json: {
    error: {
      code: 402,
      message:
        "This request would exceed your available credits given your current in-flight requests. Retry after in-flight requests settle, or add credits.",
      metadata: {
        reason: "in_flight_budget_exhausted",
        limit_source: "openrouter_in_flight_budget",
      },
    },
  },
};

const lintWhileSpendingSettles = Effect.fn(function* lintWhileSpendingSettles(retryAfter: string) {
  const settling = replying({ ...SPENDING_SETTLES, headers: { "retry-after": retryAfter } });
  const reply = yield* inTurn([settling], answering(yes));
  const { env, requests } = yield* fakeProvider(reply);
  const setup = { ci: "fail", rules: [CALL_RULE] };
  const run = yield* lintOnce({ files: FILES, setup, env: { ...env, CI: "true" } });
  const { length } = yield* requests;
  return { asked: length, findings: findingLines(run) };
});

const waitsForTheSpending = Effect.fn(function* test() {
  const { asked, findings } = yield* lintWhileSpendingSettles("1");
  deepStrictEqual({ asked, findings }, { asked: 2, findings: [LOG_FINDING] });
});

const failsWhileSpendingSettles = Effect.fn(function* test() {
  const { asked, findings } = yield* lintWhileSpendingSettles("3600");
  deepStrictEqual(
    { asked, findings },
    {
      asked: 1,
      findings: [
        `log.js:1:1: oxlint-plugin-decision: typesafe/jev-latest: http 402: ${SPENDING_SETTLES.json.error.message}; 1 questions about this file have no answer [Error/decision(any-call)]`,
      ],
    },
  );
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
    files: { "src/log.js": "one();\ntwo();\nten();\n" },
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
  assertInclude(stderr, `${PASSES}: ${CLEF}: http 400: ${crashOf("one()")} (first in src/log.js)`);
});

const warnsOnceForManyFiles = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(crashesEachTime);
  const files = { "one.js": "one();\n", "two.js": "two();\n", "ten.js": "ten();\n" };
  const { stderr } = yield* lintOnce({ files, setup: { model: CLEF, rules: [CALL_RULE] }, env });
  const [before, ...warnings] = Str.split(PASSES)(stderr);
  deepStrictEqual({ before, warnings: warnings.length }, { before: "", warnings: 1 }, stderr);
});

const countsManyRequests = Effect.fn(function* test() {
  const run = yield* failManyRequests("fail", { CI: "true" });
  deepStrictEqual(findingLines(run), [
    `src/log.js:1:1: oxlint-plugin-decision: ${CLEF}: http 400: ${crashOf("one()")}; 3 questions about this file have no answer [Error/decision(any-call)]`,
  ]);
});

const explainsTheFailure = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(refusesTheKey);
  const setup = { explain: "json", rules: [CALL_RULE] };
  const run = yield* lintOnce({ files: FILES, setup, env });
  assertInclude(run.stderr, `"error":"${REASON}"`);
  assertInclude(run.stderr, '"reported":false');
});

layer(nodeServices, { excludeTestServices: true })("CI when ci is fail", (it) => {
  it.effect.each(NO_ANSWERS)("fails when the provider $name", failsInCi);

  it.effect("fails once for each reason", countsByReason);

  it.effect("fails for a missing answer and for a missing line", tellsTheKindsApart);

  it.effect.each(HIDDEN)("says why it fails when $name hides it", saysWhatIsHidden);
});

layer(nodeServices, { excludeTestServices: true })("a failed decision request", (it) => {
  it.effect("warns once for all files and lets the run pass", warnsOnceAndPasses);

  it.effect("asks nothing more after two files in a row got no answer in time", stopsAsking);

  it.effect.each(SPENT)("only warns in CI when http $status says $message", warnsInCiWhenSpent);

  it.effect("is sent again when earlier spending has settled", waitsForTheSpending);

  it.effect(
    "fails the run in CI when earlier spending settles too late",
    failsWhileSpendingSettles,
  );

  it.effect("warns once when each message names its own request", warnsOnceForManyRequests);

  it.effect(
    "warns once for all files when each message names its own request",
    warnsOnceForManyFiles,
  );

  it.effect("fails the run in CI once when each message names its own request", countsManyRequests);

  it.effect("is explained with its reason", explainsTheFailure);
});
