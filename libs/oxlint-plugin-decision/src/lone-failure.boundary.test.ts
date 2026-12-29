import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual } from "@effect/vitest/utils";
import { findingLines, outputOf, placesIn } from "@r_masseater/oxlint-trial/findings";
import { lint, lintOnce, makeProject } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { yes, answering, replying, yesIf } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.lone-failure.about-the-file */
const ABOUT_THE_FILE = {
  rules: [{ ...LOG_RULE, letTheModelReadTheWholeFile: true, context: { scope: "file" } }],
};

type Replier = ReturnType<typeof answering>;

type Asked = Parameters<Parameters<typeof answering>[0]>[0];

/** @hime5 oxlint-plugin-decision.test.lone-failure.files */
const FILES = { "a.js": "log(1);\nlog(2);\nbad(log(3));\nlog(4);\n" };

/** @hime5 oxlint-plugin-decision.test.lone-failure.other-places */
const OTHER_PLACES = ["a.js:1:1", "a.js:2:1", "a.js:3:5", "a.js:4:1"];

/** @hime5 oxlint-plugin-decision.test.lone-failure.every-place */
const EVERY_PLACE = ["a.js:1:1", "a.js:2:1", "a.js:3:1", "a.js:3:5", "a.js:4:1"];

/** @hime5 oxlint-plugin-decision.test.lone-failure.jev */
const JEV = "typesafe/jev-latest";

/** @hime5 oxlint-plugin-decision.test.lone-failure.clef */
const CLEF = "cloudflare/@cf/cloudflare/clef-flash";

const findsLogs = answering(({ snippet }) => yesIf(Str.includes("log(")(snippet)));

const isBad = ({ snippet }: Asked): boolean => Str.startsWith("bad(")(snippet);

const badRequest =
  (failure: Replier): Replier =>
  (received) => {
    if (pipe(received.asked, Arr.some(isBad))) {
      return failure(received);
    }
    return findsLogs(received);
  };

const badAnswer = (answer: unknown): Replier =>
  answering((asked) => {
    if (isBad(asked)) {
      return answer;
    }
    return yes();
  });

const badLeftOut: Replier = (received) =>
  findsLogs({
    ...received,
    asked: pipe(
      received.asked,
      Arr.filter((asked) => !isBad(asked)),
    ),
  });

/** @hime5 oxlint-plugin-decision.test.lone-failure.long-enough-ms */
const LONG_ENOUGH_MS = 600_000;

/** @hime5 oxlint-plugin-decision.test.lone-failure.one-failure */
interface OneFailure {
  readonly name: string;
  readonly model: string;
  readonly reply: Replier;
  readonly reason: string;
  readonly timeoutMs?: number;
}

/** @hime5 oxlint-plugin-decision.test.lone-failure.one-failures */
const ONE_FAILURES: readonly OneFailure[] = [
  {
    name: "refused by the provider",
    model: CLEF,
    reply: badRequest(replying({ status: 400, json: { errors: [{ message: "too odd" }] } })),
    reason: "http 400: too odd",
  },
  {
    name: "failing again and again",
    model: CLEF,
    timeoutMs: 5000,
    reply: badRequest(replying({ status: 503, json: { errors: [{ message: "overloaded" }] } })),
    reason: "http 503: overloaded",
  },
  {
    name: "never answered",
    model: CLEF,
    timeoutMs: 5000,
    reply: badRequest(() => Effect.never),
    reason: "timeout",
  },
  {
    name: "refused by the model",
    model: JEV,
    reply: badAnswer({ type: "refusal" }),
    reason: "refused",
  },
  { name: "left out", model: JEV, reply: badLeftOut, reason: "no valid answer" },
  {
    name: "answered out of range",
    model: JEV,
    reply: badAnswer({ type: "noul", noul: 7 }),
    reason: "no valid answer",
  },
  {
    name: "answered in an unknown way",
    model: JEV,
    reply: badAnswer({ type: "essay", text: "maybe" }),
    reason: "no valid answer",
  },
  {
    name: "answered like a location question",
    model: JEV,
    reply: badAnswer({ type: "choice", choice: "L1", probabilities: { L1: 1 } }),
    reason: "no valid answer",
  },
];

const oneFailure = Effect.fn(function* test({
  model,
  reply,
  reason,
  timeoutMs = LONG_ENOUGH_MS,
}: OneFailure) {
  const { env, asked, forget } = yield* fakeProvider(reply);
  const cwd = yield* makeProject({
    files: FILES,
    setup: { model, timeoutMs, rules: [LOG_RULE] },
  });
  const run = yield* lint(cwd, { env });
  deepStrictEqual(placesIn(run), OTHER_PLACES, outputOf(run));
  assertInclude(run.stderr, reason);
  yield* forget;
  const again = yield* lint(cwd, { env });
  const questions = yield* asked;
  deepStrictEqual(
    { places: placesIn(again), askedAgain: pipe(questions, Arr.map(isBad), Arr.dedupe) },
    { places: OTHER_PLACES, askedAgain: [true] },
  );
});

/** @hime5 oxlint-plugin-decision.test.lone-failure.severities */
const SEVERITIES = [
  { name: "an error", severity: "error" },
  { name: "a warning", severity: "warn" },
] as const;

const failingRun = Effect.fn(function* test({ severity }: (typeof SEVERITIES)[number]) {
  const { env } = yield* fakeProvider(badAnswer({ type: "refusal" }));
  const run = yield* lintOnce({
    files: FILES,
    setup: { ci: "fail", rules: [LOG_RULE] },
    rules: { "decision/logs": severity },
    env: { ...env, CI: "true" },
  });
  deepStrictEqual(
    { exit: run.exit, places: Arr.dedupe(placesIn(run)) },
    { exit: "failed", places: EVERY_PLACE },
    outputOf(run),
  );
  assertInclude(run.stdout, "refused");
});

layer(nodeServices, { excludeTestServices: true })("one question that is", (it) => {
  it.effect.each(ONE_FAILURES)("$name costs no other answer and is asked again", oneFailure);

  it.effect.each(SEVERITIES)(
    "without an answer fails CI next to the findings of a rule that is $name",
    failingRun,
  );
});

const silentModel = Effect.fn(function* test() {
  const { env } = yield* fakeProvider((received) => {
    if (Str.includes("clef")(received.path)) {
      return Effect.never;
    }
    return findsLogs(received);
  });
  const setup = { model: [CLEF, JEV], timeoutMs: 5000, rules: [LOG_RULE] };
  const run = yield* lintOnce({ files: FILES, setup, env });
  deepStrictEqual(placesIn(run), EVERY_PLACE, outputOf(run));
  assertInclude(run.stderr, "timeout");
});

/** @hime5 oxlint-plugin-decision.test.lone-failure.rest */
interface Rest {
  readonly name: string;
  readonly reply: Replier;
  readonly reason: string;
  readonly timeoutMs?: number;
}

/** @hime5 oxlint-plugin-decision.test.lone-failure.rests */
const RESTS: readonly Rest[] = [
  {
    name: "the key is refused",
    reply: replying({ status: 401, json: { errors: [{ message: "Authentication error" }] } }),
    reason: "http 401: Authentication error",
  },
  {
    name: "the daily allocation is used up",
    reply: replying({
      status: 429,
      json: {
        errors: [{ code: 3036, message: "You have used up your daily free allocation of neurons" }],
      },
    }),
    reason: "http 429: You have used up your daily free allocation",
  },
  {
    name: "the key has spent its limit",
    reply: replying({
      status: 403,
      json: { error: { code: 403, message: "Key limit exceeded (monthly limit)" } },
    }),
    reason: "http 403: Key limit exceeded",
  },
  {
    name: "the provider wants to be paid",
    reply: replying({ status: 402, json: { errors: [{ message: "Payment required" }] } }),
    reason: "http 402: Payment required",
  },
  {
    name: "the provider wants to be paid after its limit has ended",
    reply: replying({
      status: 402,
      headers: { "x-ratelimit-reset": "1" },
      json: { errors: [{ message: "Payment required" }] },
    }),
    reason: "http 402: Payment required",
  },
  {
    name: "the provider wants a longer wait than the file has",
    timeoutMs: 60_000,
    reply: replying({
      status: 429,
      headers: { "retry-after": "3600" },
      json: { errors: [{ message: "Too many requests" }] },
    }),
    reason: "http 429: Too many requests",
  },
];

const restingProvider = Effect.fn(function* test({
  reply,
  reason,
  timeoutMs = LONG_ENOUGH_MS,
}: Rest) {
  const { env, asked } = yield* fakeProvider(reply);
  const run = yield* lintOnce({
    files: { "a.js": "log(1);\n", "b.js": "log(2);\n", "c.js": "log(3);\n" },
    setup: { model: CLEF, timeoutMs, rules: [LOG_RULE] },
    env,
  }).pipe(Effect.timeout("20 seconds"), Effect.orDie);
  const { length } = yield* asked;
  deepStrictEqual({ asked: length }, { asked: 1 });
  assertInclude(run.stderr, reason);
});

const hiddenError = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(
    replying({ json: { error: { code: 502, message: "Provider returned error" } } }),
  );
  const setup = { model: "openrouter/typesafe/jev-latest", timeoutMs: 5000, rules: [LOG_RULE] };
  const run = yield* lintOnce({ files: FILES, setup, env });
  assertInclude(run.stderr, "http 502: Provider returned error");
});

/** @hime5 oxlint-plugin-decision.test.lone-failure.block */
interface Block {
  readonly message: string;
  readonly metadata?: object;
  readonly source: string;
  readonly places: readonly string[];
}

/** @hime5 oxlint-plugin-decision.test.lone-failure.prompt-injection */
const PROMPT_INJECTION = "Request blocked: prompt injection patterns detected";

/** @hime5 oxlint-plugin-decision.test.lone-failure.blocks */
const BLOCKS: readonly Block[] = [
  {
    message: PROMPT_INJECTION,
    source: FILES["a.js"],
    places: EVERY_PLACE,
  },
  {
    message: "Request blocked by content filter: [CREDIT_CARD]",
    source: "log(1000);\nlog(2000);\nbad();log(3000);\nlog(4000);\n",
    places: ["a.js:1:1", "a.js:2:1", "a.js:3:1", "a.js:3:7", "a.js:4:1"],
  },
  {
    message:
      'acme/decider requires moderation on Acme. Your input was flagged for "violence". No credits were charged.',
    metadata: {
      reasons: ["violence"],
      flagged_input: "bad()",
      provider_name: "Acme",
      model_slug: "acme/decider",
    },
    source: FILES["a.js"],
    places: EVERY_PLACE,
  },
];

const blocking = (message: string, metadata: object = {}): Replier =>
  replying({ status: 403, json: { error: { message, code: 403, metadata } } });

const blockedCode = Effect.fn(function* test({ message, metadata, source, places }: Block) {
  const { env } = yield* fakeProvider(badRequest(blocking(message, metadata)));
  const run = yield* lintOnce({
    files: { "a.js": source, "b.js": "log(5);\n" },
    setup: { ci: "fail", rules: [LOG_RULE] },
    rules: { "decision/logs": "warn" },
    env: { ...env, CI: "true" },
  });
  const failures = pipe(findingLines(run), Arr.filter(Str.includes("have no answer")));
  deepStrictEqual(
    { exit: run.exit, places: placesIn(run), failures },
    {
      exit: "failed",
      places: [...places, "b.js:1:1"],
      failures: [
        `a.js:3:1: oxlint-plugin-decision: ${JEV}: http 403: ${message}; 1 questions about this file have no answer [Warning/decision(logs)]`,
      ],
    },
    outputOf(run),
  );
});

const blockedFile = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(blocking(PROMPT_INJECTION));
  const run = yield* lintOnce({ files: FILES, setup: ABOUT_THE_FILE, env });
  const { length } = yield* requests;
  deepStrictEqual({ findings: findingLines(run), requests: length }, { findings: [], requests: 2 });
  assertInclude(run.stderr, PROMPT_INJECTION);
});

/** @hime5 oxlint-plugin-decision.test.lone-failure.most-questions */
const MOST_QUESTIONS = 2;

const refusesAsTooLong = replying({
  status: 400,
  json: { detail: { type: "max_tokens_exceeded", message: "The request is too long" } },
});

const tooLong = Effect.fn(function* test() {
  const { env } = yield* fakeProvider((received) => {
    if (received.asked.length > MOST_QUESTIONS) {
      return refusesAsTooLong(received);
    }
    return findsLogs(received);
  });
  const run = yield* lintOnce({ files: FILES, setup: { rules: [LOG_RULE] }, env });
  deepStrictEqual(
    { places: placesIn(run), stderr: run.stderr },
    { places: EVERY_PLACE, stderr: "" },
  );
});

/** @hime5 oxlint-plugin-decision.test.lone-failure.calls-in-long-file */
const CALLS_IN_LONG_FILE = 40;

/** @hime5 oxlint-plugin-decision.test.lone-failure.long */
const LONG = 90_000;

/** @hime5 oxlint-plugin-decision.test.lone-failure.long-file */
const LONG_FILE = pipe(
  Arr.makeBy(CALLS_IN_LONG_FILE, (index) => `log(${String(index)});\n`),
  Arr.join(""),
  Str.concat(`//${Str.repeat(LONG)("-")}\n`),
);

/** @hime5 oxlint-plugin-decision.test.lone-failure.long-files */
const LONG_FILES = [
  { name: "is reported when no part of it fits", fits: 0, tooLong: 40, requests: 2 },
  { name: "is asked about in parts that fit", fits: 20, tooLong: 0, requests: 4 },
] as const;

const isTooLong = Str.includes("split it into parts");

const longFile = Effect.fn(function* test({
  fits,
  tooLong: unread,
  requests: sent,
}: (typeof LONG_FILES)[number]) {
  const { env, requests } = yield* fakeProvider((received) => {
    if (received.asked.length > fits) {
      return refusesAsTooLong(received);
    }
    return findsLogs(received);
  });
  const run = yield* lintOnce({ files: { "a.js": LONG_FILE }, setup: ABOUT_THE_FILE, env });
  const { length } = yield* requests;
  deepStrictEqual(
    {
      findings: placesIn(run).length,
      tooLong: pipe(findingLines(run), Arr.filter(isTooLong)).length,
      requests: length,
    },
    { findings: CALLS_IN_LONG_FILE, tooLong: unread, requests: sent },
    outputOf(run),
  );
});

/** @hime5 oxlint-plugin-decision.test.lone-failure.rules-of-one-call */
const RULES_OF_ONE_CALL = [
  { ...LOG_RULE, id: "short", question: "Log?" },
  { ...LOG_RULE, id: "longer", question: "Does this call write to a log?" },
  { ...LOG_RULE, id: "longest", question: "Does this call write to a log of the shop?" },
];

const lintOneCall = Effect.fn(function* lintOneCall(reply: Replier) {
  const { env, requests } = yield* fakeProvider(reply);
  const setup = { rules: RULES_OF_ONE_CALL };
  const run = yield* lintOnce({ files: { "a.js": "log(1);\n" }, setup, env });
  const { length } = yield* requests;
  return { run, requests: length };
});

const unreadableCall = Effect.fn(function* test() {
  const { run, requests } = yield* lintOneCall(refusesAsTooLong);
  deepStrictEqual(
    { tooLong: pipe(findingLines(run), Arr.filter(isTooLong)).length, requests },
    { tooLong: RULES_OF_ONE_CALL.length, requests: 2 },
    outputOf(run),
  );
});

const blockedQuestion = Effect.fn(function* test() {
  const { run } = yield* lintOneCall((received) => {
    if (
      pipe(
        received.asked,
        Arr.some(({ instructions }) => Str.includes("Log?")(instructions)),
      )
    ) {
      return blocking(PROMPT_INJECTION)(received);
    }
    return findsLogs(received);
  });
  deepStrictEqual(placesIn(run), ["a.js:1:1", "a.js:1:1"], outputOf(run));
  assertInclude(run.stderr, PROMPT_INJECTION);
});

/** @hime5 oxlint-plugin-decision.test.lone-failure.longest-read */
const LONGEST_READ = 50_000;

/** @hime5 oxlint-plugin-decision.test.lone-failure.long-first */
const LONG_FIRST = `log("${Str.repeat(LONGEST_READ)("-")}");\nlog(1);\nlog(2);\nlog(3);\n`;

const placeIn = (line: string): string => pipe(Str.split(line, ": "), Arr.headNonEmpty);

const longFirst = Effect.fn(function* test() {
  const { env } = yield* fakeProvider((received) => {
    const isLong = pipe(
      received.asked,
      Arr.some(({ snippet }) => snippet.length > LONGEST_READ),
    );
    if (isLong) {
      return refusesAsTooLong(received);
    }
    return findsLogs(received);
  });
  const run = yield* lintOnce({ files: { "a.js": LONG_FIRST }, setup: ABOUT_THE_FILE, env });
  deepStrictEqual(
    {
      places: placesIn(run),
      tooLong: pipe(findingLines(run), Arr.filter(isTooLong), Arr.map(placeIn)),
    },
    { places: ["a.js:1:1", "a.js:2:1", "a.js:3:1", "a.js:4:1"], tooLong: ["a.js:1:1"] },
    outputOf(run),
  );
});

/** @hime5 oxlint-plugin-decision.test.lone-failure.dense-chars */
const DENSE_CHARS = 10_000;

/** @hime5 oxlint-plugin-decision.test.lone-failure.dense-call */
interface DenseCall {
  readonly name: string;
  readonly light: string;
  readonly setup: object;
}

/** @hime5 oxlint-plugin-decision.test.lone-failure.dense-calls */
const DENSE_CALLS: readonly DenseCall[] = [
  { name: "a shorter one next to the same file", light: "--", setup: ABOUT_THE_FILE },
  { name: "a longer one without a context", light: "----", setup: { rules: [LOG_RULE] } },
];

const denseFirst = Effect.fn(function* test({ light, setup }: DenseCall) {
  const calls = pipe(
    ["長", light],
    Arr.map((text) => `log("${Str.repeat(DENSE_CHARS)(text)}");\n`),
    Arr.join(""),
  );
  const { env } = yield* fakeProvider((received) => {
    if (
      pipe(
        received.asked,
        Arr.some(({ snippet }) => Str.includes("長")(snippet)),
      )
    ) {
      return refusesAsTooLong(received);
    }
    return findsLogs(received);
  });
  const run = yield* lintOnce({ files: { "a.js": calls }, setup, env });
  deepStrictEqual(
    {
      places: placesIn(run),
      tooLong: pipe(findingLines(run), Arr.filter(isTooLong), Arr.map(placeIn)),
    },
    { places: ["a.js:1:1", "a.js:2:1"], tooLong: ["a.js:1:1"] },
    outputOf(run),
  );
});

layer(nodeServices, { excludeTestServices: true })("a provider with a content filter", (it) => {
  it.effect.each(BLOCKS)("that says $message fails CI at the blocked code only", blockedCode);

  it.effect("is asked twice when it blocks the file that all questions share", blockedFile);

  it.effect("that blocks the question of one rule leaves the other rules running", blockedQuestion);
});

layer(nodeServices, { excludeTestServices: true })("a decision provider", (it) => {
  it.effect("that never answers takes no time from the next one", silentModel);

  it.effect.each(RESTS)("is asked once when $name", restingProvider);

  it.effect("that hides an error in a good response is quoted", hiddenError);

  it.effect("that finds a request too long gets shorter ones", tooLong);

  it.effect.each(LONG_FILES)("that finds a request with a long file too long: it $name", longFile);

  it.effect("that finds a call too long is asked twice, however many rules ask", unreadableCall);

  it.effect("that finds one long call too long answers about the calls after it", longFirst);

  it.effect.each(DENSE_CALLS)("that finds one dense call too long answers about $name", denseFirst);
});

/** @hime5 oxlint-plugin-decision.test.lone-failure.throwing-files */
const THROWING_FILES = {
  "a.js": "\n\n\nlog(3);\n",
  "b.js": "log(1);\nlog(2);\nexplode();\n",
  "c.js": "\n\n\nlog(4);\n",
};

/** @hime5 oxlint-plugin-decision.test.lone-failure.throwing-select */
const THROWING_SELECT = `import { createDecisionPlugin } from "@r_masseater/oxlint-plugin-decision";

export default createDecisionPlugin({
  model: "typesafe/jev-latest",
  rules: [
    {
      id: "logs",
      target: "call",
      question: "Does this call log?",
      select: (node, { name }) => {
        if (name === "explode") {
          throw new Error("cannot select");
        }
        return true;
      },
    },
  ],
});
`;

/** @hime5 oxlint-plugin-decision.test.lone-failure.other-plugin */
const OTHER_PLUGIN = `export default {
  meta: { name: "other" },
  rules: {
    explode: {
      create: () => ({
        "CallExpression:exit": (node) => {
          if (node.callee.name === "explode") {
            throw new Error("cannot lint");
          }
        },
      }),
    },
  },
};
`;

/** @hime5 oxlint-plugin-decision.test.lone-failure.throwers */
const THROWERS = [
  {
    name: "the select of a rule",
    project: { files: { ...THROWING_FILES, "plugin.mjs": THROWING_SELECT } },
  },
  {
    name: "a rule of another plugin",
    project: {
      files: { ...THROWING_FILES, "other.mjs": OTHER_PLUGIN },
      jsPlugins: ["./other.mjs"],
      rules: { "decision/logs": "error", "other/explode": "error" },
    },
  },
] as const;

const nextFile = Effect.fn(function* test({ project }: (typeof THROWERS)[number]) {
  const { env } = yield* fakeProvider(findsLogs);
  const run = yield* lintOnce({ ...project, setup: { rules: [LOG_RULE] }, env });
  deepStrictEqual(placesIn(run), ["a.js:4:1", "c.js:4:1"], outputOf(run));
});

layer(nodeServices, { excludeTestServices: true })("a file that is given up because of", (it) => {
  it.effect.each(THROWERS)("$name leaves no finding in the next file", nextFile);
});
