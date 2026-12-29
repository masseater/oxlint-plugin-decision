import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual } from "@effect/vitest/utils";
import { findingLines, outputOf, placesIn } from "@r_masseater/oxlint-trial/findings";
import { lint, lintOnce, makeProject } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, inTurn, no, replying, yes } from "@r_masseater/oxlint-trial/replies";
import {
  Array as Arr,
  Boolean as Bool,
  Effect,
  Latch,
  Number as Num,
  Order,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

type Replier = ReturnType<typeof answering>;

/** @hime5 oxlint-plugin-decision.test.request-sizes.small */
const SMALL = {
  calls: 1,
  callChars: 10,
  rules: 1,
  questionChars: 10,
  restChars: 0,
  context: { scope: "node" },
} as const;

/** @hime5 oxlint-plugin-decision.test.request-sizes.jev */
const JEV = { ...SMALL, model: "typesafe/jev-latest" };

/** @hime5 oxlint-plugin-decision.test.request-sizes.clef */
const CLEF = { ...SMALL, model: "cloudflare/@cf/cloudflare/clef-flash" };

/** @hime5 oxlint-plugin-decision.test.request-sizes.places */
const PLACES = ["a.js:1:1", "a.js:2:1"];

/** @hime5 oxlint-plugin-decision.test.request-sizes.cases */
const CASES = [
  { ...JEV, name: "64 questions of a file", calls: 64, sent: "64" },
  { ...JEV, name: "65 questions of a file", calls: 65, sent: "64 1" },
  { ...JEV, name: "126,000 bytes of code", calls: 2, callChars: 63_000, sent: "2" },
  { ...JEV, name: "130,000 bytes of code", calls: 2, callChars: 65_000, sent: "1 1" },
  {
    ...JEV,
    name: "100,000 bytes of code and of the source around it",
    calls: 2,
    callChars: 50_000,
    context: { scope: "lines", before: 0, after: 0 },
    sent: "1 1",
  },
  {
    ...JEV,
    name: "65 questions next to a file of 100,000 bytes",
    calls: 65,
    restChars: 100_000,
    context: { scope: "file" },
    sent: "64 1",
  },
  {
    ...JEV,
    name: "120,000 bytes of code and questions",
    callChars: 30_000,
    rules: 2,
    questionChars: 45_000,
    sent: "2",
  },
  {
    ...JEV,
    name: "140,000 bytes of code and questions",
    callChars: 30_000,
    rules: 2,
    questionChars: 55_000,
    sent: "1 1",
  },
  { ...CLEF, name: "64 questions about one call", rules: 64, sent: "64" },
  { ...CLEF, name: "65 questions about one call", rules: 65, sent: "64 1" },
] as const;

/** @hime5 oxlint-plugin-decision.test.request-sizes.call-chars */
const CALL_CHARS = 40;

const callOf = (index: number, chars: number): string => {
  const { length } = "log()";
  return `log(${Str.padStart(chars - length, "_")(String(index))})`;
};

const fillsRequests = Effect.fn(function* test(one: (typeof CASES)[number]) {
  const { env, requests } = yield* fakeProvider(answering(yes));
  const calls = pipe(
    Arr.makeBy(one.calls, (index) => `${callOf(index, one.callChars)};\n`),
    Arr.join(""),
  );
  const source = `${calls}//${Str.repeat(one.restChars)("-")}\n`;
  const rules = Arr.makeBy(one.rules, (index) => ({
    ...LOG_RULE,
    id: `rule-${String(index)}`,
    letTheModelReadTheWholeFile: true,
    context: one.context,
    question: Str.padEnd(one.questionChars, "?")(`Rule ${String(index)}`),
  }));
  const setup = { model: one.model, timeoutMs: 60_000, rules };
  const run = yield* lintOnce({ files: { "a.js": source }, setup, env });
  const received = yield* requests;
  const sizes = pipe(
    received,
    Arr.map(({ asked }) => asked.length),
    (all) => Arr.sort(all, Order.flip(Order.Number)),
    Arr.map(String),
    Arr.join(" "),
  );
  deepStrictEqual(
    { sent: sizes, findings: placesIn(run).length, stderr: run.stderr },
    { sent: one.sent, findings: one.calls * one.rules, stderr: "" },
  );
});

/** @hime5 oxlint-plugin-decision.test.request-sizes.clef-flash-bytes */
const CLEF_FLASH_BYTES = 49_152;

/** @hime5 oxlint-plugin-decision.test.request-sizes.most-bytes */
const MOST_BYTES = [
  { model: "cloudflare/@cf/cloudflare/clef", bytes: 131_072 },
  { model: "cloudflare/@cf/cloudflare/clef-2", bytes: 131_072 },
  { model: CLEF.model, bytes: CLEF_FLASH_BYTES },
  { model: "cloudflare/@cf/cloudflare/clef-omni", bytes: 128_000 },
  { model: JEV.model, bytes: 128_000 },
  { model: "openrouter/typesafe/jev-latest", bytes: 128_000 },
] as const;

/** @hime5 oxlint-plugin-decision.test.request-sizes.question-bytes */
const QUESTION_BYTES = 1000;

const sendsWhatFits = Effect.fn(function* test({ model, bytes }: (typeof MOST_BYTES)[number]) {
  const { env, asked } = yield* fakeProvider(answering(yes));
  const fits = bytes - QUESTION_BYTES;
  const source = pipe(
    [fits, Num.increment(bytes)],
    Arr.map((chars, index) => callOf(index, chars)),
    Arr.join(";\n"),
  );
  const setup = { model, timeoutMs: 60_000, rules: [LOG_RULE] };
  const run = yield* lintOnce({ files: { "a.js": source }, setup, env });
  const questions = yield* asked;
  const sent = pipe(
    questions,
    Arr.map(({ snippet }) => snippet.length),
  );
  deepStrictEqual({ sent, places: placesIn(run) }, { sent: [fits], places: PLACES }, run.stderr);
  assertInclude(outputOf(run), "split it into parts that the model can read");
});

/** @hime5 oxlint-plugin-decision.test.request-sizes.bytes-per-token */
const BYTES_PER_TOKEN = 2;

const isOfClef = ({ model }: (typeof MOST_BYTES)[number]): boolean =>
  Str.startsWith("cloudflare/")(model);

/** @hime5 oxlint-plugin-decision.test.request-sizes.cut-call */
const CUT_CALL = "log(1)";

const readingUpTo =
  (windowTokens: number): Replier =>
  (received) => {
    const answers = pipe(
      received.asked,
      Arr.map(({ id }) => [id, no()] as const),
      Rec.fromEntries,
    );
    const isCut = pipe(
      received.asked,
      Arr.some(({ snippet }) => snippet === CUT_CALL),
    );
    const usage = {
      input_tokens: Bool.match(isCut, {
        onTrue: () => windowTokens,
        onFalse: () => Num.decrement(windowTokens),
      }),
      output_tokens: 0,
    };
    return replying({ json: { success: true, errors: [], result: { answers, usage } } })(received);
  };

const usesNoAnswerAboutCutCode = Effect.fn(function* test({
  model,
  bytes,
}: (typeof MOST_BYTES)[number]) {
  const { env, asked, forget } = yield* fakeProvider(readingUpTo(bytes / BYTES_PER_TOKEN));
  const files = { "a.js": `${CUT_CALL};\nlog(2);\n` };
  const cwd = yield* makeProject({ files, setup: { model, rules: [LOG_RULE] } });
  const first = yield* lint(cwd, { env });
  yield* forget;
  const second = yield* lint(cwd, { env });
  const questions = yield* asked;
  const askedAgain = pipe(
    questions,
    Arr.map(({ snippet }) => snippet),
  );
  const tooLong = `a.js:1:1: [logs] ${model}: cannot read this much code at once; split it into parts that the model can read [Error/decision(logs)]`;
  deepStrictEqual(
    { first: findingLines(first), second: findingLines(second), askedAgain },
    { first: [tooLong], second: [tooLong], askedAgain: [CUT_CALL] },
    outputOf(first),
  );
});

const reportsWhatFitsNowhere = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(answering(yes));
  const setup = { ci: "fail", model: CLEF.model, rules: [LOG_RULE] };
  const files = { "a.js": `log(${Str.repeat(CLEF_FLASH_BYTES)("1")});\n` };
  const run = yield* lintOnce({
    files,
    setup,
    rules: { "decision/logs": "error" },
    env: { ...env, CI: "1" },
  });
  const { length } = yield* requests;
  deepStrictEqual(
    { exit: run.exit, places: placesIn(run), requests: length },
    { exit: "failed", places: ["a.js:1:1"], requests: 0 },
  );
  assertInclude(outputOf(run), "split it into parts that the model can read");
});

/** @hime5 oxlint-plugin-decision.test.request-sizes.first-waits */
const firstWaits = Effect.gen(function* firstWaits() {
  const secondCame = yield* Latch.make();
  const saysYes = answering(yes);
  return yield* inTurn(
    [(received): ReturnType<typeof saysYes> => Effect.andThen(secondCame.await, saysYes(received))],
    (received) => Effect.andThen(secondCame.open, saysYes(received)),
  );
});

/** @hime5 oxlint-plugin-decision.test.request-sizes.at-once */
interface AtOnce {
  readonly name: string;
  readonly source: string;
  readonly model: string | readonly string[];
  readonly findings: readonly string[];
}

/** @hime5 oxlint-plugin-decision.test.request-sizes.two-requests */
const TWO_REQUESTS: readonly AtOnce[] = [
  { name: "about two calls", source: "log(1);\nlog(2);\n", model: CLEF.model, findings: PLACES },
  {
    name: "to two models",
    source: "log(1);\n",
    model: [CLEF.model, JEV.model],
    findings: ["a.js:1:1", "a.js:1:1"],
  },
];

const atTheSameTime = Effect.fn(function* test({ source, model, findings }: AtOnce) {
  const reply = yield* firstWaits;
  const { env } = yield* fakeProvider(reply);
  const setup = { model, timeoutMs: 60_000, rules: [LOG_RULE] };
  const run = yield* lintOnce({ files: { "a.js": source }, setup, env });
  deepStrictEqual({ findings: placesIn(run), stderr: run.stderr }, { findings, stderr: "" });
});

/** @hime5 oxlint-plugin-decision.test.request-sizes.large */
const LARGE = [
  { model: JEV.model, calls: 4000, callChars: 25 },
  { model: CLEF.model, calls: 1500, callChars: 25 },
] as const;

const inLittleMemory = Effect.fn(function* test({
  model,
  calls,
  callChars,
}: (typeof LARGE)[number]) {
  const { env } = yield* fakeProvider(answering(yes));
  const lines = Arr.makeBy(calls, (index) => `${callOf(index, callChars)};\n`);
  const setup = {
    model,
    timeoutMs: 60_000,
    rules: [{ ...LOG_RULE, letTheModelReadTheWholeFile: true, context: { scope: "file" } }],
  };
  const run = yield* lintOnce({
    files: { "a.js": pipe(lines, Arr.join("")) },
    setup,
    env: { ...env, NODE_OPTIONS: "--max-old-space-size=200" },
  });
  deepStrictEqual(
    { findings: placesIn(run).length, stderr: run.stderr },
    { findings: calls, stderr: "" },
  );
});

/** @hime5 oxlint-plugin-decision.test.request-sizes.calls-on-a-line */
const CALLS_ON_A_LINE = 4000;

const surroundsLongLines = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(answering(yes));
  const calls = Arr.makeBy(CALLS_ON_A_LINE, (index) => callOf(index, CALL_CHARS));
  const setup = { model: JEV.model, rules: [{ ...LOG_RULE, context: { scope: "lines" } }] };
  const files = {
    "bundle.js": `// one\n${pipe(calls, Arr.join(";"))};\n// two\n`,
    "small.js": "// small\nlog(1);\n",
  };
  const run = yield* lintOnce({
    files,
    setup,
    env: { ...env, NODE_OPTIONS: "--max-old-space-size=200" },
  });
  const { length } = yield* requests;
  deepStrictEqual(
    { findings: placesIn(run).length, requests: length, stderr: run.stderr },
    { findings: Num.increment(CALLS_ON_A_LINE), requests: 1, stderr: "" },
  );
});

/** @hime5 oxlint-plugin-decision.test.request-sizes.bundle */
const BUNDLE = { calls: 9000, callChars: 330 };

const reportsABundle = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(answering(yes));
  const lines = Arr.makeBy(BUNDLE.calls, (index) => `${callOf(index, BUNDLE.callChars)};\n`);
  const setup = {
    model: JEV.model,
    rules: [{ ...LOG_RULE, letTheModelReadTheWholeFile: true, context: { scope: "file" } }],
  };
  const files = { "bundle.js": pipe(lines, Arr.join("")), "small.js": "log(1);\n" };
  const run = yield* lintOnce({ files, setup, env });
  const { length } = yield* requests;
  deepStrictEqual(
    { findings: placesIn(run).length, requests: length, stderr: run.stderr },
    { findings: Num.increment(BUNDLE.calls), requests: 1, stderr: "" },
  );
});

/** @hime5 oxlint-plugin-decision.test.request-sizes.many-calls */
const MANY_CALLS = 1000;

const stopsWhenRefused = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(
    replying({ status: 401, json: { errors: [{ message: "bad key" }] } }),
  );
  const lines = Arr.makeBy(MANY_CALLS, (index) => `${callOf(index, CALL_CHARS)};\n`);
  const setup = {
    model: CLEF.model,
    timeoutMs: 60_000,
    rules: [{ ...LOG_RULE, letTheModelReadTheWholeFile: true, context: { scope: "file" } }],
  };
  const run = yield* lintOnce({ files: { "a.js": pipe(lines, Arr.join("")) }, setup, env });
  const { length } = yield* requests;
  deepStrictEqual(
    { exit: run.exit, isStopped: length < MANY_CALLS },
    { exit: "passed", isStopped: true },
    `${String(length)} requests`,
  );
  assertInclude(run.stderr, "http 401: bad key");
});

layer(nodeServices, { excludeTestServices: true })("the requests about one file", (it) => {
  it.effect.each(TWO_REQUESTS)("$name are sent at the same time", atTheSameTime);

  it.effect("are not all sent once the key is refused", stopsWhenRefused);

  it.effect.each(LARGE)(
    "fit into 200 MB for $calls calls next to the whole file ($model)",
    inLittleMemory,
  );

  it.effect("fit into 200 MB for a long line of calls next to its lines", surroundsLongLines);
});

layer(nodeServices, { excludeTestServices: true })("one request holds", (it) => {
  it.effect.each(MOST_BYTES)("no more than $bytes bytes for $model", sendsWhatFits);

  it.effect.each(pipe(MOST_BYTES, Arr.filter(isOfClef)))(
    "no code that $model has cut, although its bytes fit",
    usesNoAnswerAboutCutCode,
  );

  it.effect(
    "no code longer than the model can read, which is reported in CI",
    reportsWhatFitsNowhere,
  );

  it.effect(
    "no context longer than the model can read, however many matches share it",
    reportsABundle,
  );

  it.effect.each(CASES)("$name or leaves the rest to the next one", fillsRequests);
});
