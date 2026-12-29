import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { placesIn } from "@r_masseater/oxlint-trial/findings";
import {
  lint,
  lintOnce,
  makeProject,
  pluginFiles,
  writeFiles,
} from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import {
  answering,
  choose,
  droppingConnection,
  inTurn,
  no,
  replying,
  yes,
} from "@r_masseater/oxlint-trial/replies";
import {
  Array as Arr,
  Boolean as Bool,
  Effect,
  Record as Rec,
  Ref,
  String as Str,
  pipe,
} from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.resting.files */
const FILES = {
  "a.js": "log(1);\n",
  "b.js": "log(2);\n",
  "c.js": "log(3);\n",
  "d.js": "log(4);\n",
};

type Asked = Parameters<Parameters<typeof answering>[0]>[0];

type Replier = ReturnType<typeof answering>;

const saysYes = answering(yes);

const silent: typeof saysYes = () => Effect.never;

const lateInBetween = Effect.fn(function* test() {
  const reply = yield* inTurn([silent, saysYes, silent], saysYes);
  const { env, asked } = yield* fakeProvider(reply);
  const setup = { timeoutMs: 5000, rules: [LOG_RULE] };
  const run = yield* lintOnce({ files: FILES, setup, env });
  const { length } = yield* asked;
  deepStrictEqual({ findings: placesIn(run).length, asked: length }, { findings: 2, asked: 4 });
});

const { "plugin.mjs": OTHER_PLUGIN = "" } = pluginFiles({
  setup: { name: "other", timeoutMs: 5000, rules: [LOG_RULE] },
});

const lintWithTwoPlugins = Effect.fn(function* lintWithTwoPlugins(
  files: Readonly<Record<string, string>>,
  reply: typeof saysYes,
) {
  const { env, asked } = yield* fakeProvider(reply);
  const run = yield* lintOnce({
    files: { ...files, "other.mjs": OTHER_PLUGIN },
    setup: { timeoutMs: 5000, rules: [LOG_RULE] },
    jsPlugins: ["./other.mjs"],
    rules: { "decision/logs": "error", "other/logs": "error" },
    env,
  });
  const { length } = yield* asked;
  return { findings: placesIn(run).length, asked: length };
});

const lateForTwoPlugins = Effect.fn(function* test() {
  const reply = yield* inTurn([silent, silent], saysYes);
  const seen = yield* lintWithTwoPlugins(FILES, reply);
  deepStrictEqual(seen, { findings: 6, asked: 5 });
});

/** @hime5 oxlint-plugin-decision.test.resting.two-scripts */
const TWO_SCRIPTS = {
  "a.vue": "<script>\nlog(1);\n</script>\n<script setup>\nlog(2);\n</script>\n",
};

const lateForTwoScripts = Effect.fn(function* test() {
  const seen = yield* lintWithTwoPlugins(TWO_SCRIPTS, silent);
  deepStrictEqual(seen, { findings: 0, asked: 3 });
});

/** @hime5 oxlint-plugin-decision.test.resting.slow-files */
const SLOW_FILES = pipe(
  FILES,
  Rec.map((source) => `log("slow");\n${source}`),
);

/** @hime5 oxlint-plugin-decision.test.resting.half-silent-case */
interface HalfSilent {
  readonly name: string;
  readonly files: Readonly<Record<string, string>>;
  readonly setup: object;
  readonly isLate: (asked: Asked) => boolean;
}

/** @hime5 oxlint-plugin-decision.test.resting.two-line-files */
const TWO_LINE_FILES = pipe(FILES, Rec.map(Str.replace("(", "(\n")));

/** @hime5 oxlint-plugin-decision.test.resting.half-silent */
const HALF_SILENT: readonly HalfSilent[] = [
  {
    name: "one of two calls",
    files: SLOW_FILES,
    setup: { model: "cloudflare/@cf/cloudflare/clef-flash", rules: [LOG_RULE] },
    isLate: ({ snippet }): boolean => snippet === 'log("slow")',
  },
  {
    name: "the line of a violation",
    files: TWO_LINE_FILES,
    setup: { rules: [{ ...LOG_RULE, location: { question: "Select the log." } }] },
    isLate: ({ type }): boolean => type === "choice",
  },
];

const halfSilent = Effect.fn(function* test({ files, setup, isLate }: HalfSilent) {
  const { env, asked } = yield* fakeProvider((received) => {
    if (pipe(received.asked, Arr.some(isLate))) {
      return silent(received);
    }
    return saysYes(received);
  });
  const run = yield* lintOnce({ files, setup: { ...setup, timeoutMs: 5000 }, env });
  const { length } = yield* asked;
  deepStrictEqual({ findings: placesIn(run).length, asked: length }, { findings: 4, asked: 8 });
});

/** @hime5 oxlint-plugin-decision.test.resting.one-bad-file */
const ONE_BAD_FILE = [
  { name: "cannot be reached", reply: droppingConnection, reason: ": network: " },
  { name: "is overloaded", reply: replying({ status: 503, json: {} }), reason: ": http 503: " },
  {
    name: "names a wait that fits in the time of the file",
    reply: replying({ status: 503, json: {}, headers: { "retry-after": "3" } }),
    reason: ": http 503: ",
  },
] as const;

const failsForTwoFiles = Effect.fn(function* test({
  reply,
  reason,
}: (typeof ONE_BAD_FILE)[number]) {
  const { env, asked } = yield* fakeProvider(reply);
  const setup = { timeoutMs: 5000, rules: [LOG_RULE] };
  const { stderr } = yield* lintOnce({ files: FILES, setup, env });
  const snippets = yield* asked.pipe(Effect.map(Arr.map(({ snippet }) => snippet)));
  const isExpected = Str.includes(reason);
  const warnings = pipe(Str.split(stderr, "\n"), Arr.filter(Str.isNonEmpty), Arr.map(isExpected));
  deepStrictEqual(
    { asked: Arr.dedupe(snippets).length, warnings },
    { asked: 2, warnings: [true] },
    stderr,
  );
});

const failsForTheFirst = (reply: Replier): Effect.Effect<Replier> =>
  Effect.map(Ref.make(""), (bad) => (received) => {
    const [{ snippet } = { snippet: "" }] = received.asked;
    return Ref.updateAndGet(bad, (first) => first || snippet).pipe(
      Effect.flatMap((first) =>
        Bool.match(first === snippet, { onTrue: () => reply, onFalse: () => saysYes })(received),
      ),
    );
  });

const failsOnce = Effect.fn(function* test({ reply }: (typeof ONE_BAD_FILE)[number]) {
  const failing = yield* failsForTheFirst(reply);
  const { env, asked } = yield* fakeProvider(failing);
  const setup = { timeoutMs: 5000, rules: [LOG_RULE] };
  const run = yield* lintOnce({ files: FILES, setup, env });
  const snippets = yield* asked.pipe(Effect.map(Arr.map(({ snippet }) => snippet)));
  deepStrictEqual(
    { findings: placesIn(run).length, asked: Arr.dedupe(snippets).length },
    { findings: 3, asked: 4 },
  );
});

/** @hime5 oxlint-plugin-decision.test.resting.year-2100 */
const YEAR_2100 = "4102444800000";

/** @hime5 oxlint-plugin-decision.test.resting.one-model-rests */
const ONE_MODEL_RESTS = [
  { name: "never answers", reply: silent, asked: 2 },
  {
    name: "names a wait that is too long",
    reply: replying({ status: 429, json: {}, headers: { "retry-after": "3600" } }),
    asked: 1,
  },
  {
    name: "names the time at which its limit ends",
    reply: replying({ status: 429, json: {}, headers: { "x-ratelimit-reset": YEAR_2100 } }),
    asked: 1,
  },
] as const;

const oneModelRests = Effect.fn(function* test({ reply, asked }: (typeof ONE_MODEL_RESTS)[number]) {
  const { env, requests } = yield* fakeProvider((received) => {
    if (received.model === "clef") {
      return reply(received);
    }
    return saysYes(received);
  });
  const model = ["cloudflare/@cf/cloudflare/clef", "cloudflare/@cf/cloudflare/clef-flash"];
  const setup = { model, timeoutMs: 5000, rules: [LOG_RULE] };
  const run = yield* lintOnce({ files: FILES, setup, env });
  const received = yield* requests;
  const toClef = pipe(
    received,
    Arr.filter((one) => one.model === "clef"),
  );
  deepStrictEqual(
    { findings: placesIn(run).length, asked: toClef.length },
    { findings: 4, asked },
    run.stderr,
  );
});

/** @hime5 oxlint-plugin-decision.test.resting.clef */
const CLEF = "cloudflare/@cf/cloudflare/clef";

/** @hime5 oxlint-plugin-decision.test.resting.clef-flash */
const CLEF_FLASH = "cloudflare/@cf/cloudflare/clef-flash";

/** @hime5 oxlint-plugin-decision.test.resting.jev */
const JEV = "typesafe/jev-latest";

/** @hime5 oxlint-plugin-decision.test.resting.print-in-the-middle */
const PRINT_IN_THE_MIDDLE = {
  "a.js": "log(1);\n",
  "b.js": "log(2);\n",
  "c.js": "print(3);\n",
  "d.js": "log(4);\n",
  "e.js": "log(5);\n",
};

const refusesTheKey = replying({ status: 401, json: {} });

const failsAtCloudflare =
  (reply: Replier): Replier =>
  (received) => {
    if (Str.includes("/ai/run/")(received.path)) {
      return reply(received);
    }
    return saysYes(received);
  };

/** @hime5 oxlint-plugin-decision.test.resting.only-logs */
const ONLY_LOGS = {
  ...LOG_RULE,
  model: CLEF,
  select: (_node: unknown, { name }: { readonly name?: string }): boolean => name === "log",
};

/** @hime5 oxlint-plugin-decision.test.resting.only-prints */
const ONLY_PRINTS = {
  ...LOG_RULE,
  id: "prints",
  select: (_node: unknown, { name }: { readonly name?: string }): boolean => name === "print",
};

/** @hime5 oxlint-plugin-decision.test.resting.provider-rests */
const PROVIDER_RESTS = [
  { name: "refuses the key", reply: refusesTheKey, asked: 1 },
  { name: "cannot be reached", reply: droppingConnection, asked: 8 },
] as const;

const providerRests = Effect.fn(function* test({ reply, asked }: (typeof PROVIDER_RESTS)[number]) {
  const provider = yield* fakeProvider(failsAtCloudflare(reply));
  const lintWith = (printModel: string): ReturnType<typeof lintOnce> =>
    lintOnce({
      files: PRINT_IN_THE_MIDDLE,
      setup: { rules: [ONLY_LOGS, { ...ONLY_PRINTS, model: printModel }] },
      env: provider.env,
    });
  yield* lintWith(CLEF_FLASH);
  const { length } = yield* provider.asked;
  const run = yield* lintWith(JEV);
  deepStrictEqual(
    { asked: length, findings: placesIn(run) },
    { asked, findings: ["c.js:1:1"] },
    run.stderr,
  );
});

const keepsWhatIsSaved = Effect.fn(function* test() {
  const reply = yield* inTurn([saysYes], silent);
  const { env, asked } = yield* fakeProvider(reply);
  const setup = { timeoutMs: 5000, rules: [LOG_RULE] };
  const cwd = yield* makeProject({ files: { "b.js": "log(2);\n" }, setup });
  yield* lint(cwd, { env });
  yield* writeFiles(cwd, {
    "a.js": "log(0);\n",
    "a2.js": "log(1);\n",
    "c.js": "log(3);\n",
    "d.js": "log(4);\n",
  });
  const run = yield* lint(cwd, { env });
  const { length } = yield* asked;
  deepStrictEqual({ findings: placesIn(run), asked: length }, { findings: ["b.js:1:1"], asked: 3 });
});

/** @hime5 oxlint-plugin-decision.test.resting.prompt-failures */
const PROMPT_FAILURES = [
  { name: "refuses to answer", reply: answering(() => ({ type: "refusal" })) },
  { name: "gives no valid answer", reply: answering(() => ({ type: "essay" })) },
  {
    name: "answers another question",
    reply: answering(() => choose({ choice: "L1", probability: 1 })),
  },
  { name: "refuses each request", reply: replying({ status: 400, json: {} }) },
] as const;

const failsInTime = Effect.fn(function* test({ reply }: (typeof PROMPT_FAILURES)[number]) {
  const { env, asked } = yield* fakeProvider(reply);
  yield* lintOnce({ files: FILES, setup: { rules: [LOG_RULE] }, env });
  const { length } = yield* asked;
  deepStrictEqual({ asked: length }, { asked: 4 });
});

const saysNo = answering(no);

const saysNoSlowly: Replier = (received) => Effect.delay(saysNo(received), "4 seconds");

const afterTheWait = Effect.fn(function* test() {
  const busy = replying({ status: 429, json: {}, headers: { "retry-after": "14" } });
  const clef = yield* inTurn([busy], saysYes);
  const jev = yield* inTurn([saysNoSlowly, saysNoSlowly], saysNo);
  const { env, requests } = yield* fakeProvider((received) => {
    if (Str.includes("clef")(received.path)) {
      return clef(received);
    }
    return jev(received);
  });
  const model = ["cloudflare/@cf/cloudflare/clef-flash", "typesafe/jev-latest"];
  const setup = { model, timeoutMs: 7000, rules: [LOG_RULE] };
  const run = yield* lintOnce({ files: FILES, setup, env });
  const received = yield* requests;
  const toClef = pipe(
    received,
    Arr.filter(({ path }) => Str.includes("clef")(path)),
  );
  deepStrictEqual(
    { findings: placesIn(run).length, toClef: toClef.length },
    { findings: 2, toClef: 3 },
    run.stderr,
  );
});

layer(nodeServices, { excludeTestServices: true })("a provider", (it) => {
  it.effect("that answers between two late files keeps being asked", lateInBetween);

  it.effect("that leaves one file late for two plugins keeps being asked", lateForTwoPlugins);

  it.effect("that leaves two scripts of one file late is asked nothing more", lateForTwoScripts);

  it.effect.each(HALF_SILENT)("that never answers about $name keeps being asked", halfSilent);

  it.effect.each(PROMPT_FAILURES)("that $name in time is asked about every file", failsInTime);

  it.effect.each(ONE_BAD_FILE)(
    "that $name for two files in a row is asked nothing more and quoted once",
    failsForTwoFiles,
  );

  it.effect.each(ONE_BAD_FILE)("that $name for one file is asked about the next ones", failsOnce);

  it.effect.each(ONE_MODEL_RESTS)(
    "whose one model $name is asked about every file with the other one",
    oneModelRests,
  );

  it.effect(
    "that names a long wait is asked again when it is over, however many files it left out",
    afterTheWait,
  );
});

layer(nodeServices, { excludeTestServices: true })("a provider at rest", (it) => {
  it.effect.each(PROVIDER_RESTS)(
    "that $name is asked with none of its models, and another provider is",
    providerRests,
  );

  it.effect("leaves the findings whose answers are saved", keepsWhatIsSaved);
});
