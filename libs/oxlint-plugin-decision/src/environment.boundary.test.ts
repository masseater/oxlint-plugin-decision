import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual } from "@effect/vitest/utils";
import {
  diagnosticsIn,
  findingLines,
  outputOf,
  placesIn,
} from "@r_masseater/oxlint-trial/findings";
import { lint, lintOnce, makeProject } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { rawServer } from "@r_masseater/oxlint-trial/raw-server";
import { answering, yes } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, Order, String as Str, pipe } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.environment.files */
const FILES = { "a.js": "log(1);\nlog(2);\n" };

/** @hime5 oxlint-plugin-decision.test.environment.places */
const PLACES = ["a.js:1:1", "a.js:2:1"];

/** @hime5 oxlint-plugin-decision.test.environment.off-in-ci */
const OFF_IN_CI =
  'oxlint-plugin-decision: CI is set, so no decision model is asked. Set ci to "fail" or "skip" to run the rules in CI.\n';

const lintWith = Effect.fn(function* lintWith(
  variables: Readonly<Record<string, string>>,
  setup: object = {},
  files: Readonly<Record<string, string>> = FILES,
) {
  const { env, requests } = yield* fakeProvider(answering(yes));
  const run = yield* lintOnce({
    files,
    setup: { rules: [LOG_RULE], ...setup },
    env: { ...env, ...variables },
  });
  const { length } = yield* requests;
  return { run, requests: length };
});

const isAsked = Effect.fn(function* isAsked(variables: Readonly<Record<string, string>>) {
  const { run } = yield* lintWith(variables);
  deepStrictEqual(
    { places: placesIn(run), stderr: run.stderr },
    { places: PLACES, stderr: "" },
    outputOf(run),
  );
});

const inCi = Effect.fn(function* test(value: string) {
  const { run, requests } = yield* lintWith({ CI: value });
  deepStrictEqual(
    { exit: run.exit, requests, stderr: run.stderr },
    { exit: "passed", requests: 0, stderr: OFF_IN_CI },
  );
});

const whenCiIsOn = Effect.fn(function* test(ci: string) {
  const { run } = yield* lintWith({ CI: "true" }, { ci });
  deepStrictEqual(
    { exit: run.exit, places: placesIn(run), stderr: run.stderr },
    { exit: "failed", places: PLACES, stderr: "" },
  );
});

const needsNoKeyWhenOff = Effect.fn(function* test() {
  const gated = {
    ...LOG_RULE,
    id: "gated",
    env: ["OPENROUTER_API_KEY"],
    model: "openrouter/acme/decider",
  };
  const { run } = yield* lintWith(
    { CI: "1", OPENROUTER_API_KEY: "" },
    { ci: "fail", rules: [LOG_RULE, gated] },
  );
  deepStrictEqual(
    { places: placesIn(run), stderr: run.stderr },
    { places: PLACES, stderr: "" },
    outputOf(run),
  );
});

/** @hime5 oxlint-plugin-decision.test.environment.switched-off */
const SWITCHED_OFF = {
  exit: "passed",
  requests: 0,
  stderr: "oxlint-plugin-decision: OXLINT_PLUGIN_DECISION is off, so no decision model is asked.\n",
};

/** @hime5 oxlint-plugin-decision.test.environment.whenever */
const WHENEVER = [
  { name: "outside CI", env: {}, setup: {} },
  { name: "in CI when ci is fail", env: { CI: "true" }, setup: { ci: "fail" } },
  { name: "in CI when ci is skip", env: { CI: "true" }, setup: { ci: "skip" } },
] as const;

const switchedOff = Effect.fn(function* test({ env, setup }: (typeof WHENEVER)[number]) {
  const { run, requests } = yield* lintWith({ ...env, OXLINT_PLUGIN_DECISION: "off" }, setup);
  deepStrictEqual({ exit: run.exit, requests, stderr: run.stderr }, SWITCHED_OFF);
});

const switchedOffBy = Effect.fn(function* test(word: string) {
  const { run, requests } = yield* lintWith({ OXLINT_PLUGIN_DECISION: word });
  deepStrictEqual({ exit: run.exit, requests, stderr: run.stderr }, SWITCHED_OFF);
});

/** @hime5 oxlint-plugin-decision.test.environment.needs-a-variable */
const NEEDS_VARIABLES = { rules: [{ ...LOG_RULE, env: ["FIRST_NEED", "SECOND_NEED"] }] };

const needsEveryVariable = Effect.fn(function* test(variables: Readonly<Record<string, string>>) {
  const { run, requests } = yield* lintWith(variables, NEEDS_VARIABLES);
  deepStrictEqual(
    { exit: run.exit, requests, stderr: run.stderr },
    { exit: "passed", requests: 0, stderr: "" },
  );
});

/** @hime5 oxlint-plugin-decision.test.environment.refused-tunnel */
const REFUSED_TUNNEL = "HTTP/1.1 403 Forbidden\r\ncontent-length: 0\r\n\r\n";

const behindTheProxy = Effect.fn(function* test() {
  const proxy = yield* rawServer(REFUSED_TUNNEL);
  const { run } = yield* lintWith({
    TYPESAFE_BASE_URL: "https://provider.invalid",
    NODE_USE_ENV_PROXY: "1",
    HTTPS_PROXY: proxy,
    https_proxy: proxy,
  });
  assertInclude(run.stderr, "UND_ERR_ABORTED: Proxy response (403)");
});

/** @hime5 oxlint-plugin-decision.test.environment.telemetry */
const TELEMETRY = [
  {
    name: "an endpoint without a scheme",
    env: { OTEL_EXPORTER_OTLP_ENDPOINT: "127.0.0.1:4317" },
  },
  {
    name: "a sampler that is not known",
    env: {
      OTEL_TRACES_EXPORTER: "otlp",
      OTEL_EXPORTER_OTLP_ENDPOINT: "http://127.0.0.1:1",
      OTEL_TRACES_SAMPLER: "jaeger_remote",
    },
  },
] as const;

/** @hime5 oxlint-plugin-decision.test.environment.secret */
const SECRET = "hidden";

/** @hime5 oxlint-plugin-decision.test.environment.no-traces */
const NO_TRACES = "oxlint-plugin-decision: the traces are not sent: ";

const withoutTraces = Effect.fn(function* test({ env }: (typeof TELEMETRY)[number]) {
  const { run } = yield* lintWith(env, {}, { ...FILES, "b.js": "log(3);\n" });
  deepStrictEqual(placesIn(run), [...PLACES, "b.js:1:1"], outputOf(run));
  const [before, ...notices] = Str.split(NO_TRACES)(run.stderr);
  deepStrictEqual({ before, notices: notices.length }, { before: "", notices: 1 }, run.stderr);
});

const withRefusedTraces = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(answering(yes));
  const run = yield* lintOnce({
    files: FILES,
    setup: { rules: [LOG_RULE] },
    format: "json",
    env: {
      ...env,
      OTEL_TRACES_EXPORTER: "otlp",
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `${String(env["TYPESAFE_BASE_URL"])}/refusing?key=${SECRET}`,
    },
  });
  const { length } = yield* diagnosticsIn(run);
  const [before, ...notices] = Str.split("oxlint-plugin-decision: trouble with the traces: ")(
    run.stderr,
  );
  deepStrictEqual(
    {
      findings: length,
      before,
      notices: notices.length,
      isShown: Str.includes(SECRET)(run.stderr),
    },
    { findings: PLACES.length, before: "", notices: 1, isShown: false },
    outputOf(run),
  );
});

const withoutCollector = Effect.fn(function* test() {
  const closed = yield* Effect.scoped(rawServer(""));
  const { run } = yield* lintWith({
    OTEL_TRACES_EXPORTER: "otlp",
    OTEL_EXPORTER_OTLP_ENDPOINT: closed,
  });
  deepStrictEqual(placesIn(run), PLACES, outputOf(run));
  assertInclude(run.stderr, "oxlint-plugin-decision: trouble with the traces: ");
  assertInclude(run.stderr, `(POST ${closed}/v1/traces)\n`);
});

const withSilentCollector = Effect.fn(function* test() {
  const silent = yield* rawServer("");
  const { run } = yield* lintWith({
    OTEL_TRACES_EXPORTER: "otlp",
    OTEL_EXPORTER_OTLP_ENDPOINT: silent,
    OTEL_EXPORTER_OTLP_TIMEOUT: "1000",
  });
  deepStrictEqual(
    { places: placesIn(run), stderr: run.stderr },
    { places: PLACES, stderr: `${NO_TRACES}no answer within 1s\n` },
  );
});

/** @hime5 oxlint-plugin-decision.test.environment.traced */
const TRACED = [
  "/v1/systemone",
  "SELECT",
  "INSERT OR REPLACE INTO asking",
  "INSERT OR REPLACE INTO answers",
];

/** @hime5 oxlint-plugin-decision.test.environment.untraced */
const UNTRACED = ["log(1)", LOG_RULE.question, "typesafe-key"];

/** @hime5 oxlint-plugin-decision.test.environment.traced-project */
const tracedProject = Effect.gen(function* tracedProject() {
  const { env, traces } = yield* fakeProvider(answering(yes));
  const variables = {
    OTEL_TRACES_EXPORTER: "otlp",
    OTEL_EXPORTER_OTLP_ENDPOINT: env["TYPESAFE_BASE_URL"] ?? "",
  };
  const cwd = yield* makeProject({ files: FILES, setup: { rules: [LOG_RULE] } });
  const lintTraced = Effect.gen(function* lintTraced() {
    const run = yield* lint(cwd, { env: { ...env, ...variables } });
    deepStrictEqual({ places: placesIn(run), stderr: run.stderr }, { places: PLACES, stderr: "" });
    return yield* traces;
  });
  return { lintTraced };
});

const sendsTraces = Effect.fn(function* test() {
  const { lintTraced } = yield* tracedProject;
  const sent = yield* lintTraced;
  const holding = (texts: readonly string[]): readonly string[] =>
    pipe(
      texts,
      Arr.filter((text) => pipe(sent, Arr.some(Str.includes(text)))),
    );
  deepStrictEqual(
    { traced: holding(TRACED), untraced: holding(UNTRACED) },
    { traced: TRACED, untraced: [] },
  );
});

const sendsNothingNew = Effect.fn(function* test() {
  const { lintTraced } = yield* tracedProject;
  const first = yield* lintTraced;
  const both = yield* lintTraced;
  deepStrictEqual(both, first);
});

layer(nodeServices, { excludeTestServices: true })("a decision model", (it) => {
  it.effect.each(["false", "0", "off", "no", "FALSE", ""])("is asked when CI is %s", (value) =>
    isAsked({ CI: value }),
  );

  it.effect.each(["true", "1", "yes"])("is not asked when CI is %s and ci is unset", inCi);

  it.effect.each(["fail", "skip"])("is asked in CI when ci is %s", whenCiIsOn);

  it.effect.each(WHENEVER)("is not asked $name when the plugin is off", switchedOff);

  it.effect.each(["OFF", "0", "false", "no"])(
    "is not asked when OXLINT_PLUGIN_DECISION is %s",
    switchedOffBy,
  );

  it.effect.each(["", "on", "1"])("is asked when OXLINT_PLUGIN_DECISION is %j", (value) =>
    isAsked({ OXLINT_PLUGIN_DECISION: value }),
  );

  it.effect.each([{}, { FIRST_NEED: "1" }, { FIRST_NEED: "1", SECOND_NEED: "" }])(
    "is not asked for a rule that lacks a variable (%o)",
    needsEveryVariable,
  );

  it.effect("needs no key for a rule that is off without it", needsNoKeyWhenOff);

  it.effect("is not blamed when a proxy refuses the way to it", behindTheProxy);
});

layer(nodeServices, { excludeTestServices: true })("a traced run", (it) => {
  it.effect("sends traces without the code, the questions and the credentials", sendsTraces);

  it.effect("sends none when it finds every answer saved", sendsNothingNew);

  it.effect("leaves stdout to the report when the traces are refused", withRefusedTraces);

  it.effect("says why no traces arrive when nothing takes them", withoutCollector);

  it.effect("does not wait longer than allowed for the traces to be taken", withSilentCollector);

  it.effect.each(TELEMETRY)("still asks when OpenTelemetry is set to $name", withoutTraces);
});

/** @hime5 oxlint-plugin-decision.test.environment.credentials */
const CREDENTIALS = [
  {
    name: "typesafe",
    model: "typesafe/jev-latest",
    unset: { TYPESAFE_API_KEY: "" },
    missing: "TYPESAFE_API_KEY",
  },
  {
    name: "openrouter",
    model: "openrouter/acme/decider",
    unset: { OPENROUTER_API_KEY: "" },
    missing: "OPENROUTER_API_KEY",
  },
  {
    name: "openrouter",
    model: "openrouter/acme/decider",
    unset: { CLOUDFLARE_API_TOKEN: "" },
    missing: "CLOUDFLARE_API_TOKEN",
  },
  {
    name: "cloudflare",
    model: "cloudflare/@cf/cloudflare/clef-flash",
    unset: { CLOUDFLARE_ACCOUNT_ID: " " },
    missing: "CLOUDFLARE_ACCOUNT_ID",
  },
  {
    name: "cloudflare",
    model: "cloudflare/@cf/cloudflare/clef",
    unset: { CLOUDFLARE_ACCOUNT_ID: "", CLOUDFLARE_API_TOKEN: "" },
    missing: "CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID",
  },
] as const;

type Credential = (typeof CREDENTIALS)[number];

const warnsAboutTheKey = Effect.fn(function* test({ name, model, unset, missing }: Credential) {
  const { run, requests } = yield* lintWith({ ...unset, CI: "1" }, { ci: "skip", model });
  deepStrictEqual(
    { exit: run.exit, requests, stderr: run.stderr },
    {
      exit: "passed",
      requests: 0,
      stderr: `oxlint-plugin-decision: ${missing} is not set, skipping ${name} models\n`,
    },
  );
});

const failsForTheKey = Effect.fn(function* test({ name, model, unset, missing }: Credential) {
  const { run } = yield* lintWith({ ...unset, CI: "1" }, { ci: "fail", model });
  deepStrictEqual(
    { exit: run.exit, findings: findingLines(run) },
    {
      exit: "failed",
      findings: [
        `a.js:1:1: oxlint-plugin-decision: ${missing} is not set; the ${name} questions about this file have no answer [Error/decision(logs)]`,
      ],
    },
    outputOf(run),
  );
});

const lintNothing = (ci: string): ReturnType<typeof lintWith> =>
  lintWith({ TYPESAFE_API_KEY: "", CI: "1" }, { ci }, { "a.js": "export const one = 1;\n" });

const missesTheKeyWithoutAMatch = Effect.fn(function* test() {
  const { run: failing } = yield* lintNothing("fail");
  const { run: skipping } = yield* lintNothing("skip");
  deepStrictEqual(
    {
      failing: { exit: failing.exit, findings: findingLines(failing) },
      skipping: { exit: skipping.exit, stderr: skipping.stderr },
    },
    {
      failing: {
        exit: "failed",
        findings: [
          "a.js:1:1: oxlint-plugin-decision: TYPESAFE_API_KEY is not set; the typesafe questions about this file have no answer [Error/decision(logs)]",
        ],
      },
      skipping: {
        exit: "passed",
        stderr: "oxlint-plugin-decision: TYPESAFE_API_KEY is not set, skipping typesafe models\n",
      },
    },
  );
});

/** @hime5 oxlint-plugin-decision.test.environment.broken-keys */
const BROKEN_KEYS = [
  { name: "TYPESAFE_API_KEY", model: "typesafe/jev-latest" },
  { name: "OPENROUTER_API_KEY", model: "openrouter/acme/decider" },
  { name: "CLOUDFLARE_API_TOKEN", model: "openrouter/acme/decider" },
  { name: "CLOUDFLARE_AI_GATEWAY_ID", model: "openrouter/acme/decider" },
  { name: "CLOUDFLARE_API_TOKEN", model: "cloudflare/@cf/cloudflare/clef-flash" },
  { name: "CLOUDFLARE_AI_GATEWAY_ID", model: "cloudflare/@cf/cloudflare/clef-flash" },
] as const;

const namesTheBrokenKey = Effect.fn(function* test({ name, model }: (typeof BROKEN_KEYS)[number]) {
  const { run, requests } = yield* lintWith({ [name]: "first\nsecond" }, { model });
  deepStrictEqual({ exit: run.exit, requests }, { exit: "passed", requests: 0 });
  assertInclude(run.stderr, `${name} holds a character that is not printable ASCII`);
});

const namesTheAccount = Effect.fn(function* test() {
  const variables = { CLOUDFLARE_ACCOUNT_ID: "0123abc # work account" };
  const { run, requests } = yield* lintWith(variables, { model: "cloudflare/@cf/cloudflare/clef" });
  deepStrictEqual({ exit: run.exit, requests }, { exit: "passed", requests: 0 });
  assertInclude(run.stderr, "CLOUDFLARE_ACCOUNT_ID must be the account id alone");
});

/** @hime5 oxlint-plugin-decision.test.environment.unusable-urls */
const UNUSABLE_URLS = [
  {
    name: "TYPESAFE_BASE_URL",
    model: "typesafe/jev-latest",
    holds: "a password",
    url: `http://me:${SECRET}@127.0.0.1`,
  },
  {
    name: "TYPESAFE_BASE_URL",
    model: "typesafe/jev-latest",
    holds: "a user name alone",
    url: `http://${SECRET}@127.0.0.1`,
  },
  {
    name: "OPENROUTER_BASE_URL",
    model: "openrouter/acme/decider",
    holds: "a password and no scheme",
    url: `me:${SECRET}@127.0.0.1`,
  },
  {
    name: "CLOUDFLARE_API_BASE_URL",
    model: "cloudflare/@cf/cloudflare/clef-flash",
    holds: "a password",
    url: `http://me:${SECRET}@127.0.0.1`,
  },
  {
    name: "TYPESAFE_BASE_URL",
    model: "typesafe/jev-latest",
    holds: "a query",
    url: `http://127.0.0.1/v1?key=${SECRET}`,
  },
  {
    name: "OPENROUTER_BASE_URL",
    model: "openrouter/acme/decider",
    holds: "a fragment",
    url: `http://127.0.0.1/v1#${SECRET}`,
  },
] as const;

const hidesTheSecret = Effect.fn(function* test({
  name,
  model,
  url,
}: (typeof UNUSABLE_URLS)[number]) {
  const variables = { [name]: url };
  const passing = yield* lintWith(variables, { model });
  const failing = yield* lintWith({ ...variables, CI: "1" }, { model, ci: "fail" });
  const printed = `${outputOf(passing.run)}${outputOf(failing.run)}`;
  deepStrictEqual(
    {
      exits: [passing.run.exit, failing.run.exit],
      isSaid: Str.includes(
        `${name} must be an HTTP URL without a user name, password, query or fragment`,
      )(printed),
      isShown: Str.includes(SECRET)(printed),
    },
    { exits: ["passed", "failed"], isSaid: true, isShown: false },
    printed,
  );
});

/** @hime5 oxlint-plugin-decision.test.environment.two-files */
const TWO_FILES = { ...FILES, "b.js": "log(3);\n" };

/** @hime5 oxlint-plugin-decision.test.environment.two-providers */
const TWO_PROVIDERS = ["typesafe/jev-latest", "openrouter/acme/decider"];

/** @hime5 oxlint-plugin-decision.test.environment.no-keys */
const NO_KEYS = { CI: "1", TYPESAFE_API_KEY: "", OPENROUTER_API_KEY: "" };

const sorted = (lines: readonly string[]): readonly string[] => Arr.sort(lines, Order.String);

const saysItOnce = Effect.fn(function* test() {
  const setup = { model: TWO_PROVIDERS };
  const skipping = yield* lintWith(NO_KEYS, { ...setup, ci: "skip" }, TWO_FILES);
  const failing = yield* lintWith(NO_KEYS, { ...setup, ci: "fail" }, TWO_FILES);
  deepStrictEqual(
    {
      warnings: pipe(skipping.run.stderr, Str.trim, Str.split("\n"), sorted),
      findings: pipe(
        findingLines(failing.run),
        Arr.map((line) => Str.replaceAll(/^.*?: | questions about.*$/gu, "")(line)),
        sorted,
      ),
    },
    {
      warnings: [
        "oxlint-plugin-decision: OPENROUTER_API_KEY is not set, skipping openrouter models",
        "oxlint-plugin-decision: TYPESAFE_API_KEY is not set, skipping typesafe models",
      ],
      findings: [
        "oxlint-plugin-decision: OPENROUTER_API_KEY is not set; the openrouter",
        "oxlint-plugin-decision: TYPESAFE_API_KEY is not set; the typesafe",
      ],
    },
  );
});

const asksTheOtherProvider = Effect.fn(function* test() {
  const { run, requests } = yield* lintWith({ OPENROUTER_API_KEY: "" }, { model: TWO_PROVIDERS });
  deepStrictEqual(
    { places: placesIn(run), requests, stderr: run.stderr },
    {
      places: PLACES,
      requests: 1,
      stderr: "oxlint-plugin-decision: OPENROUTER_API_KEY is not set, skipping openrouter models\n",
    },
  );
});

const failsNextToTheFindings = Effect.fn(function* test() {
  const { run, requests } = yield* lintWith(
    { CI: "1", OPENROUTER_API_KEY: "" },
    { model: TWO_PROVIDERS, ci: "fail" },
  );
  const [missing = "", ...findings] = findingLines(run);
  assertInclude(missing, "a.js:1:1: oxlint-plugin-decision: OPENROUTER_API_KEY is not set");
  deepStrictEqual(
    { exit: run.exit, findings: findings.length, places: placesIn(run), requests },
    { exit: "failed", findings: PLACES.length, places: ["a.js:1:1", ...PLACES], requests: 1 },
    outputOf(run),
  );
});

layer(nodeServices, { excludeTestServices: true })("without the credentials", (it) => {
  it.effect.each(CREDENTIALS)("$missing a run in CI warns when ci is skip", warnsAboutTheKey);

  it.effect.each(CREDENTIALS)("$missing a run in CI fails when ci is fail", failsForTheKey);

  it.effect("a run in CI says so also when no code matches a rule", missesTheKeyWithoutAMatch);

  it.effect.each(BROKEN_KEYS)("$name with a line break is named and not sent", namesTheBrokenKey);

  it.effect("an account id with a comment is named and not sent", namesTheAccount);

  it.effect.each(UNUSABLE_URLS)("$name with $holds is named without its value", hidesTheSecret);

  it.effect("a run says once for each provider what is missing", saysItOnce);

  it.effect("of one provider a run still asks the other one", asksTheOtherProvider);

  it.effect(
    "of one provider a failing run keeps the findings of the other",
    failsNextToTheFindings,
  );
});
