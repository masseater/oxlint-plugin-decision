import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { explanationsIn } from "@r_masseater/oxlint-trial/explanations";
import { findingLines, placesIn } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, inTurn, replying, showingPage, yes } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, Predicate, String as Str, pipe } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.provider-errors.files */
const FILES = { "a.js": "log(1);\nlog(2);\n" };

/** @hime5 oxlint-plugin-decision.test.provider-errors.setup */
const SETUP = { timeoutMs: 20_000, rules: [LOG_RULE] };

const passedOn = (metadata: object): object => ({
  error: { message: "Provider returned error", metadata },
});

/** @hime5 oxlint-plugin-decision.test.provider-errors.quoted-chars */
const QUOTED_CHARS = 200;

/** @hime5 oxlint-plugin-decision.test.provider-errors.quoted-line */
const QUOTED_LINE = pipe("quoted", Str.padEnd(QUOTED_CHARS, " words"));

/** @hime5 oxlint-plugin-decision.test.provider-errors.bodies */
const BODIES = [
  {
    status: 400,
    json: { errors: [{ message: "one" }, { message: "two" }] },
    reason: "http 400: one; two",
  },
  { status: 422, json: { detail: [{ msg: "one" }, { msg: "two" }] }, reason: "http 422: one; two" },
  { status: 400, json: { detail: "as text" }, reason: "http 400: as text" },
  { status: 403, json: { detail: { message: "in detail" } }, reason: "http 403: in detail" },
  {
    status: 404,
    headers: { location: "/elsewhere" },
    json: { error: { message: "in error" } },
    reason: "http 404: in error",
  },
  {
    status: 400,
    json: { success: false, error: [{ code: 7003, message: "one" }, { message: "two" }] },
    reason: "http 400: one; two",
  },
  {
    status: 401,
    json: passedOn({ provider_name: "Acme", raw: '{"error":{"message":"Invalid API key"}}' }),
    reason: "http 401: Provider returned error (Acme: Invalid API key)",
  },
  {
    status: 422,
    json: passedOn({ raw: { detail: [{ msg: "Field required" }] } }),
    reason: "http 422: Provider returned error (Field required)",
  },
  {
    status: 400,
    json: passedOn({ provider_name: "Acme", raw: `${QUOTED_LINE}left out` }),
    reason: `http 400: Provider returned error (Acme: ${QUOTED_LINE})`,
  },
  {
    status: 400,
    json: passedOn({ provider_name: "Acme", raw: '{"request_id":"r-1"}' }),
    reason: "http 400: Provider returned error",
  },
  {
    status: 400,
    json: passedOn({ provider_name: "Acme", raw: "\nThe model is gone\ntrace 1" }),
    reason: "http 400: Provider returned error (Acme: The model is gone)",
  },
  { status: 400, json: passedOn({ raw: " " }), reason: "http 400: Provider returned error" },
  { status: 400, json: { fault: "unknown" }, reason: "http 400: request failed" },
  { status: 300, json: {}, reason: "http 300: request failed" },
  { status: 200, json: { error: { code: 400, message: "inside" } }, reason: "http 400: inside" },
  { status: 200, json: { error: { message: "no code" } }, reason: "http 200: no code" },
] as const;

const warningsAbout = (reason: string): string =>
  `oxlint-plugin-decision: the decision model did not answer about some code, so it passes: typesafe/jev-latest: ${reason} (first in a.js)\n`;

const quotes = Effect.fn(function* test({ reason, ...reply }: (typeof BODIES)[number]) {
  const { env, requests } = yield* fakeProvider(replying(reply));
  const run = yield* lintOnce({ files: FILES, setup: SETUP, env });
  const { length } = yield* requests;
  deepStrictEqual(
    { exit: run.exit, requests: length, warnings: run.stderr },
    { exit: "passed", requests: 1, warnings: warningsAbout(reason) },
  );
});

/** @hime5 oxlint-plugin-decision.test.provider-errors.not-answers */
const NOT_ANSWERS = [
  { name: "no answers", json: { model: "jev-latest" }, reason: 'Missing key\n  at ["answers"]' },
  {
    name: "answers in a list",
    json: { model: "jev-latest", answers: ["yes"] },
    reason: 'Expected object\n  at ["answers"]',
  },
  { name: "a text for the body", json: "yes", reason: "Expected object" },
] as const;

const refusesTheResponse = Effect.fn(function* test({
  json,
  reason,
}: (typeof NOT_ANSWERS)[number]) {
  const { env, requests } = yield* fakeProvider(replying({ json }));
  const run = yield* lintOnce({ files: FILES, setup: SETUP, env });
  const { length } = yield* requests;
  deepStrictEqual(
    { exit: run.exit, requests: length, warnings: run.stderr },
    { exit: "passed", requests: 1, warnings: warningsAbout(`invalid response: ${reason}`) },
  );
});

const namesTheAskedModel = Effect.fn(function* test(served: object) {
  const { env } = yield* fakeProvider(replying({ json: { ...served, answers: { s0: yes() } } }));
  const run = yield* lintOnce({ files: { "a.js": "log(1);\n" }, setup: SETUP, env });
  deepStrictEqual(findingLines(run), [
    "a.js:1:1: [logs] typesafe/jev-latest answered yes (0.95 >= 0.90): Does this call log? [Error/decision(logs)]",
  ]);
});

const unreachable = Effect.fn(function* test() {
  const { env } = yield* Effect.scoped(fakeProvider(answering(yes)));
  const { TYPESAFE_BASE_URL: closed = "" } = env;
  const run = yield* lintOnce({ files: FILES, setup: SETUP, env });
  deepStrictEqual(
    { exit: run.exit, warnings: run.stderr },
    {
      exit: "passed",
      warnings: warningsAbout(
        `network: Transport error (POST ${closed}/v1/systemone): ECONNREFUSED`,
      ),
    },
  );
});

/** @hime5 oxlint-plugin-decision.test.provider-errors.redirects */
const REDIRECTS = [
  { status: 302, path: "/login?state=secret" },
  { status: 308, path: "/v1/systemone" },
] as const;

const redirectedTo = (status: number, target: string): string =>
  warningsAbout(
    `http ${String(status)}: redirects to ${target}, which is not followed; check the base URL of the provider`,
  );

const staysAtTheAddress = Effect.fn(function* test({ status, path }: (typeof REDIRECTS)[number]) {
  const other = yield* fakeProvider(answering(yes));
  const { TYPESAFE_BASE_URL: address = "" } = other.env;
  const { env } = yield* fakeProvider(
    replying({ status, headers: { location: `${address}${path}` }, json: {} }),
  );
  const run = yield* lintOnce({ files: FILES, setup: SETUP, env });
  const { length } = yield* other.requests;
  const [target] = Str.split(path, "?");
  deepStrictEqual(
    { exit: run.exit, sentOn: length, warnings: run.stderr },
    {
      exit: "passed",
      sentOn: 0,
      warnings: redirectedTo(status, `${address}${target}`),
    },
  );
});

const namesTheWholeAddress = Effect.fn(function* test() {
  const status = 302;
  const headers = { location: "/login?state=secret" };
  const { env } = yield* fakeProvider(replying({ status, headers, json: {} }));
  const { TYPESAFE_BASE_URL: address = "" } = env;
  const run = yield* lintOnce({ files: FILES, setup: SETUP, env });
  strictEqual(run.stderr, redirectedTo(status, `${address}/login`));
});

const asksAgain = Effect.fn(function* test(first: ReturnType<typeof replying>) {
  const reply = yield* inTurn([first], answering(yes));
  const { env, requests } = yield* fakeProvider(reply);
  const run = yield* lintOnce({ files: FILES, setup: SETUP, env });
  const { length } = yield* requests;
  deepStrictEqual(
    { places: placesIn(run), requests: length, stderr: run.stderr },
    { places: ["a.js:1:1", "a.js:2:1"], requests: 2, stderr: "" },
  );
});

layer(nodeServices, { excludeTestServices: true })("a provider that answers", (it) => {
  it.effect.each(BODIES)("$status with $json is quoted and not asked again", quotes);

  it.effect.each(NOT_ANSWERS)("$name is said to be invalid", refusesTheResponse);

  it.effect.each([{}, { model: "" }])(
    "without the served model (%o) is named by the model asked",
    namesTheAskedModel,
  );

  it.effect("nothing at all is named as a network failure", unreachable);

  it.effect.each(REDIRECTS)("$status is not followed to $path", staysAtTheAddress);

  it.effect("a redirect to a path is quoted with the whole address", namesTheWholeAddress);

  it.effect.each(["408", "429", "500", "503"])("%s once is asked again", (status) =>
    asksAgain(replying({ status: Number(status), json: {} })),
  );

  it.effect.each(["errors", "error"])(
    "no reply from the model once, told in %s, is asked again",
    (key) =>
      asksAgain(
        replying({
          status: 400,
          json: { [key]: [{ code: 2005, message: "Failed to get response from provider" }] },
        }),
      ),
  );

  it.effect("429 once is asked again, whatever the provider behind it says", () =>
    asksAgain(
      replying({ status: 429, json: passedOn({ raw: "Busy. Add credits for a higher limit." }) }),
    ),
  );

  it.effect("502 with a page that is no JSON once is asked again", () =>
    asksAgain(showingPage({ status: 502 })),
  );
});

/** @hime5 oxlint-plugin-decision.test.provider-errors.large */
const LARGE = "http 422: large";

/** @hime5 oxlint-plugin-decision.test.provider-errors.too-long */
const TOO_LONG = [
  { name: "the status 413", status: 413, json: { detail: "large" }, reason: "http 413: large" },
  {
    name: "max_tokens_exceeded",
    status: 422,
    json: { error: { type: "max_tokens_exceeded", message: "large" } },
    reason: LARGE,
  },
  {
    name: "context_length_exceeded",
    status: 422,
    json: { error: { type: "context_length_exceeded", message: "large" } },
    reason: LARGE,
  },
  {
    name: "string_too_long",
    status: 422,
    json: { detail: [{ type: "string_too_long", msg: "large" }] },
    reason: LARGE,
  },
  {
    name: "payload_too_large",
    status: 422,
    json: { errors: [{ type: "payload_too_large", message: "large" }] },
    reason: LARGE,
  },
] as const;

type TooLong = Readonly<(typeof TOO_LONG)[number]>;

const halves = Effect.fn(function* test(failure: TooLong) {
  const { env, requests } = yield* fakeProvider((received) => {
    const [, second] = received.asked;
    if (Predicate.isNotUndefined(second)) {
      return replying(failure)(received);
    }
    return answering(yes)(received);
  });
  const run = yield* lintOnce({ files: FILES, setup: SETUP, env });
  const received = yield* requests;
  deepStrictEqual(
    {
      places: placesIn(run),
      asked: pipe(
        received,
        Arr.map(({ asked }) => String(asked.length)),
        Arr.join(" "),
      ),
      stderr: run.stderr,
    },
    { places: ["a.js:1:1", "a.js:2:1"], asked: "2 1 1", stderr: "" },
  );
});

const gaveUp = Effect.fn(function* test(failure: TooLong) {
  const { env, requests } = yield* fakeProvider(replying(failure));
  const setup = { ...SETUP, explain: "json" };
  const run = yield* lintOnce({ files: { "a.js": "log(1);\n" }, setup, env });
  const { length } = yield* requests;
  const explained = pipe(
    explanationsIn(run),
    Arr.map(({ error, reported }) => ({ error, reported })),
  );
  deepStrictEqual(
    { findings: findingLines(run), requests: length, explained },
    {
      findings: [
        `a.js:1:1: [logs] typesafe/jev-latest: ${failure.reason}; split it into parts that the model can read [Error/decision(logs)]`,
      ],
      requests: 1,
      explained: [{ error: failure.reason, reported: true }],
    },
  );
});

layer(nodeServices, { excludeTestServices: true })("a request that is too long by", (it) => {
  it.effect.each(TOO_LONG)("$name is sent in halves", halves);

  it.effect.each(TOO_LONG)("$name is reported when it holds one question", gaveUp);
});
