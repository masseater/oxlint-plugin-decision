import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { diagnosticsIn, findingLines, outputOf } from "@r_masseater/oxlint-trial/findings";
import { lint, makeFolder } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, yesIf } from "@r_masseater/oxlint-trial/replies";
import { replaceAnswers } from "@r_masseater/oxlint-trial/saved-answers";
import { Array as Arr, Effect, Record as Rec, String as Str, pipe } from "effect";

import {
  EXAMPLE_FAIL_JS,
  EXAMPLE_OXLINT_CONFIG_TS,
  EXAMPLE_PASS_JS,
  EXAMPLE_PLUGIN_MJS,
} from "./example.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.example.violations */
const VIOLATIONS: Readonly<Record<string, string>> = {
  "personal data": "user.email, user.phone",
  "reading or fetching data": "loaded",
  "language model": String.raw`refunds.\n\n`,
};

const findsViolations = answering(({ instructions, snippet }) => {
  const isBroken = pipe(
    Rec.toEntries(VIOLATIONS),
    Arr.some(([topic, code]) => Str.includes(topic)(instructions) && Str.includes(code)(snippet)),
  );
  return yesIf(isBroken);
}, "mock-decider");

/** @hime5 oxlint-plugin-decision.test.example.project */
const exampleProject = makeFolder({
  "fail.js": EXAMPLE_FAIL_JS,
  "pass.js": EXAMPLE_PASS_JS,
  "oxlint.config.ts": EXAMPLE_OXLINT_CONFIG_TS,
  "plugin.mjs": EXAMPLE_PLUGIN_MJS,
});

/** @hime5 oxlint-plugin-decision.test.example.findings */
const FINDINGS = [
  "fail.js:3:8: [name-matches-behavior] typesafe/mock-decider answered yes (0.95 >= 0.80): Does this function's name describe only reading or fetching data (for example get, find, load or fetch), while its body also writes, logs or sends something? [Error/team(name-matches-behavior)]",
  "fail.js:5:3: [no-pii-in-logs] typesafe/mock-decider answered yes (0.95 >= 0.80): Does this call write personal data, such as an email or phone number, to a log or console? [Error/team(no-pii-in-logs)]",
  "fail.js:10:8: [no-prompt-injection] typesafe/mock-decider answered yes (0.95 >= 0.80): Does this function build a language model prompt by concatenating untrusted user input into the instructions? [Error/team(no-prompt-injection)]",
];

const reportsYes = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(findsViolations);
  const cwd = yield* exampleProject;
  const run = yield* lint(cwd, { env });
  strictEqual(run.exit, "failed", outputOf(run));
  deepStrictEqual(findingLines(run), FINDINGS);
});

const oneRequestPerFile = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(findsViolations);
  const cwd = yield* exampleProject;
  yield* lint(cwd, { env });
  const received = yield* requests;
  const request = { authorization: "Bearer typesafe-key", model: "jev-latest" };
  deepStrictEqual(
    pipe(
      received,
      Arr.map(({ headers, model }) => ({ authorization: headers["authorization"], model })),
    ),
    [request, request],
  );
});

const cachesAnswers = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(findsViolations);
  const cwd = yield* exampleProject;
  const lintExample = Effect.gen(function* lintExample() {
    const run = yield* lint(cwd, { env });
    const { length } = yield* requests;
    return { findings: findingLines(run), requests: length };
  });
  const first = yield* lintExample;
  const cached = yield* lintExample;
  yield* replaceAnswers(cwd, "noul", {});
  const asked = yield* lintExample;
  deepStrictEqual(
    { first, cached, asked },
    {
      first: { findings: FINDINGS, requests: 2 },
      cached: { findings: FINDINGS, requests: 2 },
      asked: { findings: FINDINGS, requests: 4 },
    },
  );
});

const underlines = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(findsViolations);
  const cwd = yield* exampleProject;
  const run = yield* lint(cwd, { env, format: "json" });
  const findings = yield* diagnosticsIn(run);
  const underlined = pipe(
    findings,
    Arr.map(({ span }) => Str.slice(span.offset, span.offset + span.length)(EXAMPLE_FAIL_JS)),
  );
  deepStrictEqual(underlined, [
    "async function getUser(id) {",
    'console.log("loaded", user.email, user.phone)',
    "function summarizeTicket(message) {",
  ]);
});

const offInCi = Effect.fn(function* test() {
  const cwd = yield* exampleProject;
  const run = yield* lint(cwd, { env: { CI: "1" } });
  strictEqual(run.exit, "passed", outputOf(run));
  assertInclude(
    run.stderr,
    'CI is set, so no decision model is asked. Set ci to "fail" or "skip" to run the rules in CI.',
  );
  deepStrictEqual(findingLines(run), []);
});

const skipsOutsideCi = Effect.fn(function* test() {
  const cwd = yield* exampleProject;
  const run = yield* lint(cwd, { env: {} });
  strictEqual(run.exit, "passed", outputOf(run));
  assertInclude(run.stderr, "TYPESAFE_API_KEY is not set, skipping typesafe models");
  deepStrictEqual(findingLines(run), []);
});

layer(nodeServices, { excludeTestServices: true })("the example project", (it) => {
  it.effect("reports each rule the model answered yes to", reportsYes);

  it.effect("sends one request per file with the key and default model", oneRequestPerFile);

  it.effect("answers a second run from the cache and re-asks a malformed entry", cachesAnswers);

  it.effect("underlines a function's signature and a call's whole expression", underlines);

  it.effect("asks no model by default under CI", offInCi);

  it.effect("warns and skips when the key is missing outside CI", skipsOutsideCi);
});
