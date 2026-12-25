import { layerTest } from "@effect/platform-node/NodeHttpServer";
import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { SqliteClient } from "@effect/sql-sqlite-node";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Boolean as Bool,
  Config,
  Context,
  Effect,
  Fiber,
  FileSystem,
  Latch,
  Layer,
  Option,
  Path,
  Predicate,
  Record as Rec,
  Ref,
  Schedule,
  Schema,
  Stream,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError, Scope } from "effect";
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import type { HttpServerError } from "effect/http";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process";

import { PASSED_ENV } from "./example.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.kept-answers.timeout */
const TIMEOUT = 120_000;

/** @hime5 oxlint-plugin-decision.test.kept-answers.ok */
const OK = 200;

/** @hime5 oxlint-plugin-decision.test.kept-answers.first-error */
const FIRST_ERROR = 300;

/** @hime5 oxlint-plugin-decision.test.kept-answers.yes */
const YES = 0.95;

/** @hime5 oxlint-plugin-decision.test.kept-answers.no */
const NO = 0.05;

/** @hime5 oxlint-plugin-decision.test.kept-answers.unknown-choice */
const UNKNOWN_CHOICE = "unknown";

/** @hime5 oxlint-plugin-decision.test.kept-answers.first */
const FIRST = 1;

/** @hime5 oxlint-plugin-decision.test.kept-answers.run-path */
const RUN_PATH = "/ai/run/";

/** @hime5 oxlint-plugin-decision.test.kept-answers.snippet-ref */
const SNIPPET_REF = /(?:snippet "|state\.snippets\.)(?<ref>\w+)/u;

/** @hime5 oxlint-plugin-decision.test.kept-answers.question */
const Question = Schema.Struct({
  type: Schema.String,
  instructions: Schema.String,
  criteria: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.body */
const Body = Schema.Struct({
  model: Schema.String,
  state: Schema.Struct({ snippets: Schema.Record(Schema.String, Schema.String) }),
  questions: Schema.Record(Schema.String, Question),
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.asked */
interface Asked {
  readonly id: string;
  readonly question: typeof Question.Type;
  readonly snippet: string;
}

/** @hime5 oxlint-plugin-decision.test.kept-answers.received */
interface Received {
  readonly path: string;
  readonly model: string;
  readonly asked: readonly Asked[];
}

/** @hime5 oxlint-plugin-decision.test.kept-answers.reply */
interface Reply {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly json: unknown;
}

/** @hime5 oxlint-plugin-decision.test.kept-answers.replier */
type Replier = (received: Received) => Effect.Effect<Reply>;

/** @hime5 oxlint-plugin-decision.test.kept-answers.fake-provider */
interface FakeProvider {
  readonly env: Readonly<Record<string, string>>;
  readonly received: Ref.Ref<readonly Received[]>;
  readonly questions: Effect.Effect<readonly Asked[]>;
  readonly count: Effect.Effect<number>;
}

const snippetFor = (body: typeof Body.Type, instructions: string): string =>
  Option.fromNullishOr(SNIPPET_REF.exec(instructions)).pipe(
    Option.flatMap(({ groups }) => Option.fromUndefinedOr(groups)),
    Option.flatMap(Rec.get("ref")),
    Option.flatMap((ref) => Rec.get(body.state.snippets, ref)),
    Option.getOrElse(() => ""),
  );

const askedIn = (body: typeof Body.Type): readonly Asked[] =>
  pipe(
    Rec.toEntries(body.questions),
    Arr.map(([id, question]) => ({
      id,
      question,
      snippet: snippetFor(body, question.instructions),
    })),
  );

const isLog = (text: string): boolean => Str.includes("log(")(text);

const chosenLine = ({ question, snippet }: Asked): string =>
  pipe(
    Str.split(snippet, "\n"),
    Arr.findFirstIndex(isLog),
    Option.map((index) => `L${String(index + FIRST)}`),
    Option.filter((label) => Rec.has(question.criteria ?? {}, label)),
    Option.getOrElse(() => UNKNOWN_CHOICE),
  );

const answerTo = (asked: Asked): unknown => {
  if (asked.question.type === "choice") {
    const choice = chosenLine(asked);
    return { type: "choice", choice, probabilities: { [choice]: YES } };
  }
  const noul = Bool.match(isLog(asked.snippet), { onTrue: () => YES, onFalse: () => NO });
  return { type: "noul", noul };
};

const answersOf = ({ model, asked }: Received, answer: (one: Asked) => unknown): Reply => ({
  json: {
    model,
    answers: pipe(
      asked,
      Arr.flatMap((one) =>
        Option.match(Option.fromUndefinedOr(answer(one)), {
          onNone: () => [],
          onSome: (value) => [[one.id, value] as const],
        }),
      ),
      Rec.fromEntries,
    ),
  },
});

const findsLogs: Replier = (received) => Effect.succeed(answersOf(received, answerTo));

const wrapped = ({ path }: Received, { status = OK, json }: Reply): unknown => {
  const hasError = Predicate.hasProperty(json, "error");
  if (Str.includes(RUN_PATH)(path) && status < FIRST_ERROR && !hasError) {
    return { success: true, errors: [], result: json };
  }
  return json;
};

const handler = (
  received: Ref.Ref<readonly Received[]>,
  reply: Replier,
): Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  HttpServerError.HttpServerError | Schema.SchemaError,
  HttpServerRequest.HttpServerRequest
> =>
  Effect.gen(function* handle() {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const json = yield* request.json;
    const body = yield* Schema.decodeUnknownEffect(Body)(json);
    const one: Received = { path: request.url, model: body.model, asked: askedIn(body) };
    yield* Ref.update(received, (all) => [...all, one]);
    const answer = yield* reply(one);
    return HttpServerResponse.jsonUnsafe(wrapped(one, answer), {
      status: answer.status ?? OK,
      headers: answer.headers ?? {},
    });
  });

const envFor = (url: string): Readonly<Record<string, string>> => ({
  TYPESAFE_API_KEY: "key",
  TYPESAFE_BASE_URL: url,
  OPENROUTER_API_KEY: "key",
  OPENROUTER_BASE_URL: url,
  CLOUDFLARE_API_TOKEN: "token",
  CLOUDFLARE_ACCOUNT_ID: "account",
  CLOUDFLARE_API_BASE_URL: url,
});

const fakeProvider = (
  reply: Replier,
): Effect.Effect<FakeProvider, HttpServerError.ServeError, Scope.Scope> =>
  Effect.gen(function* start() {
    const received = yield* Ref.make<readonly Received[]>([]);
    const served = HttpRouter.serve(HttpRouter.add("POST", "/*", handler(received, reply)), {
      disableLogger: true,
      disableListenLog: true,
    });
    const context = yield* Layer.build(served.pipe(Layer.provideMerge(layerTest)));
    const url = yield* HttpServer.addressFormattedWith((address) => Effect.succeed(address)).pipe(
      Effect.provideContext(context),
    );
    const questions = Ref.get(received).pipe(Effect.map(Arr.flatMap(({ asked }) => asked)));
    const count = questions.pipe(Effect.map(({ length }) => length));
    return { env: envFor(url), received, questions, count };
  });

/** @hime5 oxlint-plugin-decision.test.kept-answers.config-file */
const CONFIG_FILE = "oxlint.config.ts";

/** @hime5 oxlint-plugin-decision.test.kept-answers.cache */
const CACHE = "node_modules/.cache/oxlint-plugin-decision";

/** @hime5 oxlint-plugin-decision.test.kept-answers.answers-file */
const ANSWERS_FILE = `${CACHE}/answers.db`;

/** @hime5 oxlint-plugin-decision.test.kept-answers.rules */
const RULES = { "team/logs": "error" };

/** @hime5 oxlint-plugin-decision.test.kept-answers.jev */
const JEV = `"typesafe/jev-latest"`;

/** @hime5 oxlint-plugin-decision.test.kept-answers.clef */
const CLEF = `"cloudflare/@cf/cloudflare/clef-flash"`;

/** @hime5 oxlint-plugin-decision.test.kept-answers.setup-parts */
interface SetupParts {
  readonly model?: string;
  readonly options?: string;
  readonly select?: string;
}

const setupWith = ({
  model = JEV,
  options = "timeoutMs: 60_000",
  select = "() => true",
}: SetupParts): string => `{
  model: ${model},
  ${options},
  rules: [{ id: "logs", target: "call", question: "Does this call log?", select: ${select} }],
}`;

/** @hime5 oxlint-plugin-decision.test.kept-answers.project */
interface Project {
  readonly files: Readonly<Record<string, string>>;
  readonly setup?: string;
  readonly rules?: Readonly<Record<string, string>>;
  readonly jsPlugins?: readonly string[];
}

/** @hime5 oxlint-plugin-decision.test.kept-answers.lint-run */
interface LintRun {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** @hime5 oxlint-plugin-decision.test.kept-answers.services */
type Services = FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner;

/** @hime5 oxlint-plugin-decision.test.kept-answers.lint-test */
type LintTest = Effect.Effect<
  void,
  PlatformError.PlatformError | HttpServerError.ServeError,
  Services | Scope.Scope
>;

const packagePath = (...segments: readonly string[]): Effect.Effect<string, never, Path.Path> =>
  Path.Path.pipe(Effect.map((path) => path.join(import.meta.dirname, "..", ...segments)));

/** @hime5 oxlint-plugin-decision.test.kept-answers.oxlint */
const oxlintPath = packagePath("node_modules", "oxlint", "bin", "oxlint");

/** @hime5 oxlint-plugin-decision.test.kept-answers.inherited-env */
const inheritedEnv = Effect.forEach(
  PASSED_ENV,
  (name) =>
    Config.option(Config.String(name)).pipe(
      Effect.orDie,
      Effect.map(Option.map((value) => [name, value] as const)),
    ),
  { concurrency: 1 },
).pipe(Effect.map((entries) => pipe(entries, Arr.getSomes, Rec.fromEntries)));

const writeFiles = (
  cwd: string,
  files: Readonly<Record<string, string>>,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    for (const [name, text] of Rec.toEntries(files)) {
      const file = path.join(cwd, name);
      yield* fs.makeDirectory(path.dirname(file), { recursive: true });
      yield* fs.writeFileString(file, text);
    }
  });

const makeProject = ({
  files,
  setup = setupWith({}),
  rules = RULES,
  jsPlugins = [],
}: Project): Effect.Effect<
  string,
  PlatformError.PlatformError,
  FileSystem.FileSystem | Path.Path | Scope.Scope
> =>
  Effect.gen(function* make() {
    const fs = yield* FileSystem.FileSystem;
    const created = yield* fs.makeTempDirectoryScoped({ prefix: "decision-" });
    const cwd = yield* fs.realPath(created);
    const plugin = yield* packagePath("dist", "index.mjs");
    const config = {
      categories: { correctness: "off" },
      jsPlugins: ["./plugin.mjs", ...jsPlugins],
      ignorePatterns: ["*.mjs", CONFIG_FILE],
      rules,
    };
    yield* writeFiles(cwd, {
      ...files,
      "plugin.mjs": `import { createDecisionPlugin } from ${toJson(plugin)};\nexport default createDecisionPlugin({ name: "team", ...${setup} });\n`,
      [CONFIG_FILE]: `export default ${toJson(config)};\n`,
    });
    return cwd;
  });

const textOf = <Err, Req>(
  stream: Stream.Stream<Uint8Array, Err, Req>,
): Effect.Effect<string, Err, Req> => stream.pipe(Stream.decodeText(), Stream.mkString);

const startLint = (
  cwd: string,
  env: Readonly<Record<string, string>>,
): Effect.Effect<
  ChildProcessSpawner.ChildProcessHandle,
  PlatformError.PlatformError,
  Services | Scope.Scope
> =>
  Effect.gen(function* start() {
    const bin = yield* oxlintPath;
    const inherited = yield* inheritedEnv;
    return yield* ChildProcess.make(
      bin,
      ["--threads", "1", "--format", "unix", "-c", CONFIG_FILE, "."],
      { cwd, env: { ...inherited, ...env }, extendEnv: false },
    );
  });

const lint = (
  cwd: string,
  env: Readonly<Record<string, string>>,
): Effect.Effect<LintRun, PlatformError.PlatformError, Services> =>
  Effect.gen(function* run() {
    const handle = yield* startLint(cwd, env);
    const [stdout, stderr, status] = yield* Effect.all(
      [textOf(handle.stdout), textOf(handle.stderr), handle.exitCode],
      { concurrency: "unbounded" },
    );
    return { stdout, stderr, status: Number(status) };
  }).pipe(Effect.scoped);

const placesIn = ({ stdout }: LintRun): readonly string[] => {
  const findings = pipe(Str.split(stdout, "\n"), Arr.filter(Str.includes("/team(")));
  return pipe(
    Arr.sort(findings, Str.Order),
    Arr.map((line) => pipe(Str.split(line, ": "), Arr.headNonEmpty)),
  );
};

const outputOf = (run: LintRun): string => `${run.stdout}${run.stderr}`;

/** @hime5 oxlint-plugin-decision.test.kept-answers.linted */
interface Linted {
  readonly run: LintRun;
  readonly seen: { readonly findings: number; readonly asked: number };
}

const lintIn = (
  cwd: string,
  provider: FakeProvider,
): Effect.Effect<Linted, PlatformError.PlatformError, Services> =>
  Effect.gen(function* lintProject() {
    const run = yield* lint(cwd, provider.env);
    const asked = yield* provider.count;
    return { run, seen: { findings: placesIn(run).length, asked } };
  });

/** @hime5 oxlint-plugin-decision.test.kept-answers.two */
const TWO = "log(1);\nlog(2);\n";

/** @hime5 oxlint-plugin-decision.test.kept-answers.three */
const THREE = `${TWO}log(3);\n`;

/** @hime5 oxlint-plugin-decision.test.kept-answers.four */
const FOUR = `${THREE}log(4);\n`;

/** @hime5 oxlint-plugin-decision.test.kept-answers.moved */
const movedCalls: LintTest = Effect.gen(function* test() {
  const provider = yield* fakeProvider(findsLogs);
  const cwd = yield* makeProject({ files: { "a.js": FOUR } });
  const first = yield* lintIn(cwd, provider);
  yield* writeFiles(cwd, { "a.js": `log(0);\n${FOUR}`, "b.js": THREE });
  const second = yield* lintIn(cwd, provider);
  deepStrictEqual(
    { first: first.seen, second: second.seen },
    { first: { findings: 4, asked: 4 }, second: { findings: 8, asked: 5 } },
  );
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.repeated */
const repeatedCalls: LintTest = Effect.gen(function* test() {
  const provider = yield* fakeProvider(findsLogs);
  const cwd = yield* makeProject({ files: { "a.js": "log(1);\nlog(1);\nlog(1);\n" } });
  const { run, seen } = yield* lintIn(cwd, provider);
  deepStrictEqual(placesIn(run), ["a.js:1:1", "a.js:2:1", "a.js:3:1"], outputOf(run));
  deepStrictEqual(seen, { findings: 3, asked: 1 });
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.parallel-runs */
const PARALLEL_RUNS = 4;

/** @hime5 oxlint-plugin-decision.test.kept-answers.nine-calls */
const NINE_CALLS = 9;

/** @hime5 oxlint-plugin-decision.test.kept-answers.parallel */
const parallelRuns: LintTest = Effect.gen(function* test() {
  const provider = yield* fakeProvider((received) =>
    Effect.delay(findsLogs(received), "300 millis"),
  );
  const cwd = yield* makeProject({ files: { "a.js": TWO, "b.js": THREE, "c.js": FOUR } });
  const runs = yield* Effect.all(
    Arr.makeBy(PARALLEL_RUNS, () => lintIn(cwd, provider)),
    { concurrency: "unbounded" },
  );
  const asked = yield* provider.count;
  deepStrictEqual(
    {
      asked,
      findings: pipe(
        runs,
        Arr.map(({ seen }) => seen.findings),
      ),
    },
    { asked: 4, findings: Arr.makeBy(PARALLEL_RUNS, () => NINE_CALLS) },
  );
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.late */
const lateAnswer: LintTest = Effect.gen(function* test() {
  const provider = yield* fakeProvider((received) =>
    Effect.delay(findsLogs(received), "3 seconds"),
  );
  const cwd = yield* makeProject({
    files: { "a.js": "log(1);\n", "b.js": "log(2);\n" },
    setup: setupWith({ options: "timeoutMs: 2000" }),
  });
  const first = yield* lintIn(cwd, provider);
  const second = yield* lintIn(cwd, provider);
  deepStrictEqual(
    { first: first.seen, second: second.seen },
    { first: { findings: 0, asked: 2 }, second: { findings: 1, asked: 3 } },
    outputOf(first.run),
  );
  assertInclude(first.run.stderr, "timeout");
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.silent-once */
interface SilentOnce {
  readonly reply: Replier;
  readonly asked: Latch.Latch;
}

/** @hime5 oxlint-plugin-decision.test.kept-answers.first-request-stays-silent */
const silentOnce: Effect.Effect<SilentOnce> = Effect.gen(function* make() {
  const requests = yield* Ref.make(FIRST);
  const asked = yield* Latch.make();
  const reply: Replier = (received) =>
    Effect.gen(function* answer() {
      const nth = yield* Ref.getAndUpdate(requests, (count) => count + FIRST);
      if (nth === FIRST) {
        yield* asked.open;
        return yield* Effect.never;
      }
      return yield* findsLogs(received);
    });
  return { reply, asked };
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.killed */
const killedRun: LintTest = Effect.gen(function* test() {
  const { reply, asked } = yield* silentOnce;
  const provider = yield* fakeProvider(reply);
  const cwd = yield* makeProject({ files: { "a.js": "log(1);\n" } });
  const killed = yield* Effect.tap(startLint(cwd, provider.env), () => asked.await);
  const other = yield* Effect.forkScoped(lintIn(cwd, provider));
  yield* Effect.sleep("3 seconds");
  const whileHeld = yield* provider.count;
  yield* killed.kill({ killSignal: "SIGKILL" });
  const { run, seen } = yield* Fiber.join(other).pipe(Effect.timeout("10 seconds"), Effect.orDie);
  deepStrictEqual(
    { whileHeld, stderr: run.stderr, ...seen },
    { whileHeld: 1, stderr: "", findings: 1, asked: 2 },
  );
});

layer(nodeServices, { excludeTestServices: true })("a saved answer", (it) => {
  it.effect("is used wherever the same code is found again", () => movedCalls, TIMEOUT);

  it.effect("is asked for once when a file repeats the code", () => repeatedCalls, TIMEOUT);

  it.effect("is asked for once by runs that work at the same time", () => parallelRuns, TIMEOUT);

  it.effect("is asked for by the next run when a run is killed", () => killedRun, TIMEOUT);

  it.effect("is kept when it comes after the time of its file", () => lateAnswer, TIMEOUT);
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.not-saved */
const NOT_SAVED = "answers are not saved";

/** @hime5 oxlint-plugin-decision.test.kept-answers.not-a-database */
const NOT_A_DATABASE = "not a database";

/** @hime5 oxlint-plugin-decision.test.kept-answers.obstacle */
interface Obstacle {
  readonly name: string;
  readonly file: string;
  readonly warning: string;
}

/** @hime5 oxlint-plugin-decision.test.kept-answers.obstacles */
const OBSTACLES: readonly Obstacle[] = [
  { name: "is not a database", file: ANSWERS_FILE, warning: "" },
  { name: "has no folder to be in", file: CACHE, warning: NOT_SAVED },
];

const unusable = ({ file, warning }: Obstacle): LintTest =>
  Effect.gen(function* test() {
    const provider = yield* fakeProvider(findsLogs);
    const files = { "a.js": TWO, "b.js": FOUR, [file]: NOT_A_DATABASE };
    const cwd = yield* makeProject({ files });
    const { run, seen } = yield* lintIn(cwd, provider);
    deepStrictEqual(seen, { findings: 6, asked: 4 }, outputOf(run));
    assertInclude(run.stderr, warning);
  });

/** @hime5 oxlint-plugin-decision.test.kept-answers.repaired */
const repaired: LintTest = Effect.gen(function* test() {
  const provider = yield* fakeProvider(findsLogs);
  const files = { "a.js": TWO, "b.js": FOUR, [ANSWERS_FILE]: NOT_A_DATABASE };
  const cwd = yield* makeProject({ files });
  yield* lint(cwd, provider.env);
  const { run, seen } = yield* lintIn(cwd, provider);
  deepStrictEqual({ ...seen, stderr: run.stderr }, { findings: 6, asked: 4, stderr: "" });
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.usable-again */
const usableAgain: LintTest = Effect.gen(function* test() {
  const fs = yield* FileSystem.FileSystem;
  const provider = yield* fakeProvider(findsLogs);
  const cwd = yield* makeProject({ files: { "a.js": TWO, [CACHE]: "a file, not a folder" } });
  yield* lint(cwd, provider.env);
  yield* fs.remove(`${cwd}/${CACHE}`);
  yield* lint(cwd, provider.env);
  const { run, seen } = yield* lintIn(cwd, provider);
  deepStrictEqual({ ...seen, stderr: run.stderr }, { findings: 2, asked: 4, stderr: "" });
});

const whileLocked = <Value, Failure, Needs>(
  cwd: string,
  work: Effect.Effect<Value, Failure, Needs>,
): Effect.Effect<Value, never, Needs> =>
  Effect.gen(function* lock() {
    const database = SqliteClient.layer({ filename: `${cwd}/${ANSWERS_FILE}` });
    const context = yield* Layer.build(database);
    const sql = Context.get(context, SqliteClient.SqliteClient);
    return yield* sql.withTransaction(work);
  }).pipe(Effect.scoped, Effect.orDie);

/** @hime5 oxlint-plugin-decision.test.kept-answers.locked */
const lockedDatabase: LintTest = Effect.gen(function* test() {
  const provider = yield* fakeProvider(findsLogs);
  const cwd = yield* makeProject({ files: { "a.js": TWO } });
  yield* lint(cwd, provider.env);
  yield* writeFiles(cwd, { "a.js": THREE });
  const { run, seen } = yield* whileLocked(cwd, lintIn(cwd, provider));
  deepStrictEqual(seen, { findings: 3, asked: 3 }, outputOf(run));
  assertInclude(run.stderr, NOT_SAVED);
});

layer(nodeServices, { excludeTestServices: true })("the file with the saved answers", (it) => {
  it.effect.each(OBSTACLES)("stops no rule when it $name", unusable, TIMEOUT);

  it.effect("is made anew when it is not a database", () => repaired, TIMEOUT);

  it.effect("is used again when its folder can be made", () => usableAgain, TIMEOUT);

  it.effect("stops no rule when another program holds it", () => lockedDatabase, TIMEOUT);
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.with-a-bad-call */
const WITH_A_BAD_CALL = { "a.js": "log(1);\nlog(2);\nbad(log(3));\nlog(4);\n" };

/** @hime5 oxlint-plugin-decision.test.kept-answers.other-places */
const OTHER_PLACES = ["a.js:1:1", "a.js:2:1", "a.js:3:5", "a.js:4:1"];

/** @hime5 oxlint-plugin-decision.test.kept-answers.every-place */
const EVERY_PLACE = ["a.js:1:1", "a.js:2:1", "a.js:3:1", "a.js:3:5", "a.js:4:1"];

/** @hime5 oxlint-plugin-decision.test.kept-answers.short-time */
const SHORT_TIME = "timeoutMs: 2500";

const isBad = ({ snippet }: Asked): boolean => Str.startsWith("bad(")(snippet);

const requestFails =
  (failure: Effect.Effect<Reply>): Replier =>
  (received) => {
    if (pipe(received.asked, Arr.some(isBad))) {
      return failure;
    }
    return findsLogs(received);
  };

/** @hime5 oxlint-plugin-decision.test.kept-answers.odd-answer */
interface OddAnswer {
  readonly value?: unknown;
}

const answerIs =
  ({ value }: OddAnswer): Replier =>
  (received) =>
    Effect.succeed(
      answersOf(received, (asked) => {
        if (isBad(asked)) {
          return value;
        }
        return answerTo(asked);
      }),
    );

/** @hime5 oxlint-plugin-decision.test.kept-answers.refused-request */
interface RefusedRequest {
  readonly status: number;
  readonly message: string;
}

const failsWith = ({ status, message }: RefusedRequest): Replier =>
  requestFails(Effect.succeed({ status, json: { errors: [{ message }] } }));

/** @hime5 oxlint-plugin-decision.test.kept-answers.one-failure */
interface OneFailure {
  readonly name: string;
  readonly model: string;
  readonly reply: Replier;
  readonly reason: string;
}

/** @hime5 oxlint-plugin-decision.test.kept-answers.one-failures */
const ONE_FAILURES: readonly OneFailure[] = [
  {
    name: "refused by the provider",
    model: CLEF,
    reply: failsWith({ status: 400, message: "too odd" }),
    reason: "http 400: too odd",
  },
  {
    name: "failing again and again",
    model: CLEF,
    reply: failsWith({ status: 503, message: "overloaded" }),
    reason: "http 503: overloaded",
  },
  {
    name: "never answered",
    model: CLEF,
    reply: requestFails(Effect.never),
    reason: "timeout",
  },
  {
    name: "refused by the model",
    model: JEV,
    reply: answerIs({ value: { type: "refusal" } }),
    reason: "refused",
  },
  { name: "left out", model: JEV, reply: answerIs({}), reason: "no valid answer" },
  {
    name: "answered out of range",
    model: JEV,
    reply: answerIs({ value: { type: "noul", noul: 7 } }),
    reason: "no valid answer",
  },
  {
    name: "answered in an unknown way",
    model: JEV,
    reply: answerIs({ value: { type: "essay", text: "maybe" } }),
    reason: "no valid answer",
  },
];

const oneFailure = ({ model, reply, reason }: OneFailure): LintTest =>
  Effect.gen(function* test() {
    const provider = yield* fakeProvider(reply);
    const setup = setupWith({ model, options: SHORT_TIME });
    const cwd = yield* makeProject({ files: WITH_A_BAD_CALL, setup });
    const run = yield* lint(cwd, provider.env);
    deepStrictEqual(placesIn(run), OTHER_PLACES, outputOf(run));
    assertInclude(run.stderr, reason);
    yield* Ref.set(provider.received, []);
    const again = yield* lint(cwd, provider.env);
    const others = yield* provider.questions.pipe(Effect.map(Arr.filter((one) => !isBad(one))));
    deepStrictEqual({ places: placesIn(again), others }, { places: OTHER_PLACES, others: [] });
  });

/** @hime5 oxlint-plugin-decision.test.kept-answers.failing */
interface Failing {
  readonly name: string;
  readonly rules: Readonly<Record<string, string>>;
}

/** @hime5 oxlint-plugin-decision.test.kept-answers.failings */
const FAILINGS: readonly Failing[] = [
  { name: "an error", rules: RULES },
  { name: "a warning", rules: { "team/logs": "warn" } },
];

const failingRun = ({ rules }: Failing): LintTest =>
  Effect.gen(function* test() {
    const provider = yield* fakeProvider(answerIs({ value: { type: "refusal" } }));
    const setup = setupWith({ options: `ci: "fail"` });
    const cwd = yield* makeProject({ files: WITH_A_BAD_CALL, setup, rules });
    const run = yield* lint(cwd, { ...provider.env, CI: "true" });
    deepStrictEqual(
      { status: run.status, places: Arr.dedupe(placesIn(run)) },
      { status: 1, places: EVERY_PLACE },
      outputOf(run),
    );
    assertInclude(run.stdout, "refused");
  });

layer(nodeServices, { excludeTestServices: true })("one question that is", (it) => {
  it.effect.each(ONE_FAILURES)("$name costs no other answer", oneFailure, TIMEOUT);

  it.effect.each(FAILINGS)(
    "without an answer fails CI next to the findings of a rule that is $name",
    failingRun,
    TIMEOUT,
  );
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.silent-model */
const silentModel: LintTest = Effect.gen(function* test() {
  const provider = yield* fakeProvider((received) => {
    if (Str.includes("clef")(received.path)) {
      return Effect.never;
    }
    return findsLogs(received);
  });
  const setup = setupWith({ model: `[${CLEF}, ${JEV}]`, options: SHORT_TIME });
  const cwd = yield* makeProject({ files: WITH_A_BAD_CALL, setup });
  const run = yield* lint(cwd, provider.env);
  deepStrictEqual(placesIn(run), EVERY_PLACE, outputOf(run));
  assertInclude(run.stderr, "timeout");
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.pause */
interface Pause {
  readonly name: string;
  readonly reply: Reply;
  readonly reason: string;
}

/** @hime5 oxlint-plugin-decision.test.kept-answers.pauses */
const PAUSES: readonly Pause[] = [
  {
    name: "the key is refused",
    reply: { status: 401, json: { errors: [{ message: "Authentication error" }] } },
    reason: "http 401: Authentication error",
  },
  {
    name: "the daily allocation is used up",
    reply: {
      status: 429,
      json: {
        errors: [{ code: 3036, message: "You have used up your daily free allocation of neurons" }],
      },
    },
    reason: "http 429: You have used up your daily free allocation",
  },
  {
    name: "the provider wants a longer wait than the file has",
    reply: {
      status: 429,
      headers: { "retry-after": "3600" },
      json: { errors: [{ message: "Too many requests" }] },
    },
    reason: "http 429: Too many requests",
  },
];

/** @hime5 oxlint-plugin-decision.test.kept-answers.asked-once */
const ASKED_ONCE = 1;

const pausedProvider = ({ reply, reason }: Pause): LintTest =>
  Effect.gen(function* test() {
    const provider = yield* fakeProvider(() => Effect.succeed(reply));
    const cwd = yield* makeProject({
      files: { "a.js": "log(1);\n", "b.js": "log(2);\n", "c.js": "log(3);\n" },
      setup: setupWith({ model: CLEF, options: SHORT_TIME }),
    });
    const { run, seen } = yield* lintIn(cwd, provider);
    strictEqual(seen.asked, ASKED_ONCE);
    assertInclude(run.stderr, reason);
  });

/** @hime5 oxlint-plugin-decision.test.kept-answers.hidden-error */
const hiddenError: LintTest = Effect.gen(function* test() {
  const provider = yield* fakeProvider(() =>
    Effect.succeed({ json: { error: { code: 502, message: "Provider returned error" } } }),
  );
  const setup = setupWith({ model: `"openrouter/typesafe/jev-latest"`, options: SHORT_TIME });
  const cwd = yield* makeProject({ files: WITH_A_BAD_CALL, setup });
  const run = yield* lint(cwd, provider.env);
  assertInclude(run.stderr, "http 502: Provider returned error");
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.most-questions */
const MOST_QUESTIONS = 2;

/** @hime5 oxlint-plugin-decision.test.kept-answers.too-long */
const tooLong: LintTest = Effect.gen(function* test() {
  const provider = yield* fakeProvider((received) => {
    if (received.asked.length > MOST_QUESTIONS) {
      return Effect.succeed({
        status: 400,
        json: { detail: { type: "max_tokens_exceeded", message: "The request is too long" } },
      });
    }
    return findsLogs(received);
  });
  const cwd = yield* makeProject({ files: WITH_A_BAD_CALL });
  const run = yield* lint(cwd, provider.env);
  deepStrictEqual(
    { places: placesIn(run), stderr: run.stderr },
    { places: EVERY_PLACE, stderr: "" },
  );
});

layer(nodeServices, { excludeTestServices: true })("a decision provider", (it) => {
  it.effect("that never answers takes no time from the next one", () => silentModel, TIMEOUT);

  it.effect.each(PAUSES)("is asked once when $name", pausedProvider, TIMEOUT);

  it.effect("that hides an error in a good response is quoted", () => hiddenError, TIMEOUT);

  it.effect("that finds a request too long gets shorter ones", () => tooLong, TIMEOUT);
});

const notInCi = (value: string): LintTest =>
  Effect.gen(function* test() {
    const provider = yield* fakeProvider(findsLogs);
    const cwd = yield* makeProject({ files: WITH_A_BAD_CALL });
    const run = yield* lint(cwd, { ...provider.env, CI: value });
    deepStrictEqual(placesIn(run), EVERY_PLACE, outputOf(run));
  });

layer(nodeServices, { excludeTestServices: true })("a decision model", (it) => {
  it.effect.each(["false", "0"])("is asked when CI is %s", notInCi, TIMEOUT);
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.throwing-files */
const THROWING_FILES = {
  "a.js": "\n\n\nlog(3);\n",
  "b.js": "log(1);\nlog(2);\nexplode();\n",
  "c.js": "\n\n\nlog(4);\n",
};

/** @hime5 oxlint-plugin-decision.test.kept-answers.explodes */
const EXPLODES = `(node, { name }) => {
  if (name === "explode") {
    throw new Error("cannot select");
  }
  return true;
}`;

/** @hime5 oxlint-plugin-decision.test.kept-answers.other-plugin */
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

/** @hime5 oxlint-plugin-decision.test.kept-answers.thrower */
interface Thrower extends Project {
  readonly name: string;
}

/** @hime5 oxlint-plugin-decision.test.kept-answers.throwers */
const THROWERS: readonly Thrower[] = [
  {
    name: "the select of a rule",
    files: THROWING_FILES,
    setup: setupWith({ select: EXPLODES }),
  },
  {
    name: "a rule of another plugin",
    files: { ...THROWING_FILES, "other.mjs": OTHER_PLUGIN },
    jsPlugins: ["./other.mjs"],
    rules: { ...RULES, "other/explode": "error" },
  },
];

const nextFile = (project: Thrower): LintTest =>
  Effect.gen(function* test() {
    const provider = yield* fakeProvider(findsLogs);
    const cwd = yield* makeProject(project);
    const run = yield* lint(cwd, provider.env);
    deepStrictEqual(placesIn(run), ["a.js:4:1", "c.js:4:1"], outputOf(run));
  });

layer(nodeServices, { excludeTestServices: true })("a file that is given up because of", (it) => {
  it.effect.each(THROWERS)("$name leaves no finding in the next file", nextFile, TIMEOUT);
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.explained-source */
const EXPLAINED_SOURCE = "const one = 1;\nlog(one);\n";

/** @hime5 oxlint-plugin-decision.test.kept-answers.explained-setup */
const EXPLAINED_SETUP = `{
  model: ["typesafe/jev-latest", "openrouter/typesafe/jev-1.16"],
  rules: [
    {
      id: "logs",
      target: "file",
      question: "Does this file log?",
      location: { question: "Select the line that logs." },
    },
    { id: "calls", target: "call", question: "Does this call log?", model: "typesafe/jev-1.16.0" },
  ],
}`;

/** @hime5 oxlint-plugin-decision.test.kept-answers.explained-question */
const ExplainedQuestion = Schema.Struct({
  id: Schema.String,
  question: Schema.String,
  probabilities: Schema.Record(Schema.String, Schema.Finite),
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.explanation */
const Explanation = Schema.Struct({
  line: Schema.Int,
  rule: Schema.String,
  served: Schema.String,
  cached: Schema.Boolean,
  questions: Schema.Array(ExplainedQuestion),
});

const decodeLine = Schema.decodeEffect(Schema.fromJsonString(Explanation));

const summaryOf = ({ questions, ...rest }: typeof Explanation.Type): unknown => ({
  ...rest,
  questions: Rec.fromEntries(
    pipe(
      questions,
      Arr.map(({ id, probabilities }) => [id, probabilities]),
    ),
  ),
});

const explanationsIn = ({ stderr }: LintRun): Effect.Effect<readonly unknown[]> => {
  const lines = pipe(Str.split(stderr, "\n"), Arr.filter(Str.isNonEmpty));
  return Effect.forEach(lines, (line) => decodeLine(line), { concurrency: 1 }).pipe(
    Effect.map(Arr.map(summaryOf)),
    Effect.orDie,
  );
};

/** @hime5 oxlint-plugin-decision.test.kept-answers.file-answers */
const FILE_ANSWERS = {
  rule: "logs",
  line: 2,
  cached: false,
  questions: { s0: { yes: 0.95 }, s0_location: { L2: 0.95 } },
};

/** @hime5 oxlint-plugin-decision.test.kept-answers.call-answers */
const CALL_ANSWERS = {
  rule: "calls",
  served: "typesafe/jev-1.16.0",
  line: 2,
  cached: false,
  questions: { s0: { yes: 0.95 } },
};

/** @hime5 oxlint-plugin-decision.test.kept-answers.every-question */
const everyQuestion: LintTest = Effect.gen(function* test() {
  const provider = yield* fakeProvider(findsLogs);
  const env = { ...provider.env, OXLINT_DECISION_EXPLAIN: "json" };
  const cwd = yield* makeProject({
    files: { "a.js": EXPLAINED_SOURCE },
    setup: EXPLAINED_SETUP,
    rules: { ...RULES, "team/calls": "error" },
  });
  const first = yield* Effect.flatMap(lint(cwd, env), explanationsIn);
  const ofFile = [
    { ...FILE_ANSWERS, served: "typesafe/jev-latest" },
    { ...FILE_ANSWERS, served: "openrouter/typesafe/jev-1.16" },
  ];
  deepStrictEqual(first, [...ofFile, CALL_ANSWERS]);
  yield* writeFiles(cwd, { "a.js": `${EXPLAINED_SOURCE}log(2);\n` });
  const second = yield* Effect.flatMap(lint(cwd, env), explanationsIn);
  deepStrictEqual(second, [
    ...ofFile,
    { ...CALL_ANSWERS, cached: true },
    { ...CALL_ANSWERS, line: 3, questions: { s1: { yes: 0.95 } } },
  ]);
});

layer(nodeServices, { excludeTestServices: true })("explain mode", (it) => {
  it.effect(
    "shows every question of a match and whether its answers were saved",
    () => everyQuestion,
    TIMEOUT,
  );
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.open-file */
const OPEN_FILE = "log(1);\n";

const messageOf = (content: object): string => {
  const body = toJson({ jsonrpc: "2.0", ...content });
  return `Content-Length: ${String(body.length)}\r\n\r\n${body}`;
};

const helloTo = (uri: string): string =>
  messageOf({
    id: 1,
    method: "initialize",
    params: {
      processId: globalThis.process.pid,
      rootUri: uri,
      capabilities: {},
      workspaceFolders: [{ uri, name: "project" }],
      initializationOptions: [
        { workspaceUri: uri, options: { configPath: CONFIG_FILE, run: "onType" } },
      ],
    },
  });

const openingOf = (uri: string): string => {
  const opened = messageOf({
    method: "textDocument/didOpen",
    params: {
      textDocument: { uri: `${uri}/a.js`, languageId: "javascript", version: 1, text: OPEN_FILE },
    },
  });
  return `${messageOf({ method: "initialized", params: {} })}${opened}`;
};

/** @hime5 oxlint-plugin-decision.test.kept-answers.session */
interface Session {
  readonly uri: string;
  readonly folder: string;
  readonly env: Readonly<Record<string, string>>;
}

const openIn = ({
  uri,
  folder,
  env,
}: Session): Effect.Effect<void, PlatformError.PlatformError, Services | Scope.Scope> =>
  Effect.gen(function* open() {
    const greeted = yield* Latch.make();
    const opening = openingOf(uri);
    const stdin = Stream.make(helloTo(uri)).pipe(
      Stream.concat(Stream.fromEffectDrain(greeted.await)),
      Stream.concat(Stream.make(opening)),
      Stream.concat(Stream.never),
      Stream.encodeText,
    );
    const bin = yield* oxlintPath;
    const inherited = yield* inheritedEnv;
    const server = yield* ChildProcess.make(bin, ["--lsp"], {
      cwd: folder,
      env: { ...inherited, ...env },
      extendEnv: false,
      stdin,
    });
    yield* server.stdout.pipe(
      Stream.runForEach(() => greeted.open),
      Effect.forkScoped,
    );
  });

/** @hime5 oxlint-plugin-decision.test.kept-answers.look-every */
const LOOK_EVERY = Schedule.spaced("50 millis");

/** @hime5 oxlint-plugin-decision.test.kept-answers.workspace */
const workspace: LintTest = Effect.gen(function* test() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { env } = yield* fakeProvider(findsLogs);
  const cwd = yield* makeProject({ files: { "a.js": OPEN_FILE } });
  const folder = yield* fs.makeTempDirectoryScoped();
  const { href: uri } = yield* Effect.orDie(path.toFileUrl(cwd));
  yield* openIn({ uri, folder, env });
  yield* fs
    .exists(path.join(cwd, ANSWERS_FILE))
    .pipe(
      Effect.repeat({ until: (found) => found, schedule: LOOK_EVERY }),
      Effect.timeout("30 seconds"),
      Effect.orDie,
    );
  const left = yield* fs.readDirectory(folder);
  deepStrictEqual(left, Arr.empty<string>());
});

layer(nodeServices, { excludeTestServices: true })("in an editor", (it) => {
  it.effect("answers are saved in the project of the open file", () => workspace, TIMEOUT);
});
