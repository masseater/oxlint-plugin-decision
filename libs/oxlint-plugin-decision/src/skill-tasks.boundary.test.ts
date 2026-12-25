import { layerTest } from "@effect/platform-node/NodeHttpServer";
import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Boolean as Bool,
  Config,
  Context,
  Effect,
  FileSystem,
  Layer,
  Number as Num,
  Option,
  Path,
  Record as Rec,
  Schema,
  Stream,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import type { HttpServerError } from "effect/http";
import type { PlatformError } from "effect/PlatformError";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process";

import {
  CI_PLUGIN,
  DEFAULT_CI_PLUGIN,
  ENABLED_CONFIG,
  EXPLAIN_RULE_OPTION_CONFIG,
  EXPLAIN_SETTINGS_CONFIG,
  EXPLAIN_TEXT_CONFIG,
  FAIL_SOURCE,
  FINISHED_NOTE,
  JUDGE_SCRIPT,
  JUDGE_SCRIPT_DEFAULT_CI,
  JUDGE_SCRIPT_VIOLATION_ONLY,
  NOT_ENABLED_CONFIG,
  PACKAGE_NAME,
  PASSED_ENV,
  PASS_SOURCE,
  RULE_NOTE,
} from "./skill-tasks.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.skill-tasks.services */
type Services = FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner;

/** @hime5 oxlint-plugin-decision.test.skill-tasks.test-error */
type TestError =
  | PlatformError
  | Schema.SchemaError
  | Config.ConfigError
  | HttpServerError.ServeError;

/** @hime5 oxlint-plugin-decision.test.skill-tasks.env */
type Env = Readonly<Record<string, string>>;

/** @hime5 oxlint-plugin-decision.test.skill-tasks.run */
interface Run {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** @hime5 oxlint-plugin-decision.test.skill-tasks.solution */
interface Solution {
  readonly plugin: string;
  readonly config: string;
}

/** @hime5 oxlint-plugin-decision.test.skill-tasks.check */
type Check = readonly [passed: boolean, problem: string];

/** @hime5 oxlint-plugin-decision.test.skill-tasks.timeout */
const TIMEOUT = 120_000;
/** @hime5 oxlint-plugin-decision.test.skill-tasks.passed */
const PASSED = 0;
/** @hime5 oxlint-plugin-decision.test.skill-tasks.failed */
const FAILED = 1;
/** @hime5 oxlint-plugin-decision.test.skill-tasks.yes */
const YES = 0.95;
/** @hime5 oxlint-plugin-decision.test.skill-tasks.no */
const NO = 0.05;
/** @hime5 oxlint-plugin-decision.test.skill-tasks.sure */
const SURE = 0.99;
/** @hime5 oxlint-plugin-decision.test.skill-tasks.first-line */
const FIRST_LINE = 1;
/** @hime5 oxlint-plugin-decision.test.skill-tasks.violation-markers */
const VIOLATION_MARKERS: readonly string[] = ["user.email", "Done:"];
/** @hime5 oxlint-plugin-decision.test.skill-tasks.unknown-choice */
const UNKNOWN_CHOICE = "unknown";
/** @hime5 oxlint-plugin-decision.test.skill-tasks.rule-code */
const RULE_CODE = "team(no-pii-in-logs)";
/** @hime5 oxlint-plugin-decision.test.skill-tasks.task-key */
const TASK_KEY = "task-key";
/** @hime5 oxlint-plugin-decision.test.skill-tasks.in-ci */
const IN_CI: Env = { CI: "true" };

/** @hime5 oxlint-plugin-decision.test.skill-tasks.question-schema */
const QuestionSchema = Schema.Struct({
  type: Schema.String,
  instructions: Schema.String,
  criteria: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});

/** @hime5 oxlint-plugin-decision.test.skill-tasks.body-schema */
const BodySchema = Schema.Struct({
  model: Schema.String,
  state: Schema.Struct({ snippets: Schema.Record(Schema.String, Schema.String) }),
  questions: Schema.Record(Schema.String, QuestionSchema),
});

type Body = typeof BodySchema.Type;
type Question = typeof QuestionSchema.Type;

class MockTypesafe extends Context.Service<MockTypesafe, { readonly baseURL: string }>()(
  "@r_masseater/oxlint-plugin-decision/skill-tasks.boundary.test/MockTypesafe",
) {}

const violates = (text: string): boolean =>
  pipe(
    VIOLATION_MARKERS,
    Arr.some((marker) => Str.includes(marker)(text)),
  );

const markedLine = (snippet: string): Option.Option<number> =>
  pipe(
    Str.split(snippet, "\n"),
    Arr.findFirstIndex(violates),
    Option.map((index) => index + FIRST_LINE),
  );

const holds = (key: string, line: number): boolean => {
  const bounds = pipe(
    Str.split(key, "-"),
    Arr.map((bound) => Number(Str.slice(FIRST_LINE)(bound))),
  );
  return Num.between(line, {
    minimum: Arr.headNonEmpty(bounds),
    maximum: Arr.lastNonEmpty(bounds),
  });
};

const choiceFor = (snippet: string, question: Question): unknown => {
  const keys = Rec.keys(
    Option.fromUndefinedOr(question.criteria).pipe(Option.getOrElse(() => ({}))),
  );
  const choice = markedLine(snippet).pipe(
    Option.flatMap((line) => Arr.findFirst(keys, (key) => holds(key, line))),
    Option.getOrElse(() => UNKNOWN_CHOICE),
  );
  return { type: "choice", choice, probabilities: { [choice]: SURE } };
};

const answerTo = (body: Body, ref: string, question: Question): unknown => {
  const snippetRef = Arr.headNonEmpty(Str.split(ref, "_"));
  const snippet = Option.getOrElse(Rec.get(body.state.snippets, snippetRef), () => "");
  if (question.type === "choice") {
    return choiceFor(snippet, question);
  }
  return {
    type: "noul",
    noul: Bool.match(violates(snippet), { onTrue: () => YES, onFalse: () => NO }),
  };
};

/** @hime5 oxlint-plugin-decision.test.skill-tasks.handler */
const handler: Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  HttpServerError.HttpServerError | Schema.SchemaError,
  HttpServerRequest.HttpServerRequest
> = Effect.gen(function* handle() {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const json = yield* request.json;
  const body = yield* Schema.decodeUnknownEffect(BodySchema)(json);
  const answers = pipe(
    body.questions,
    Rec.map((question, ref) => answerTo(body, ref, question)),
  );
  return HttpServerResponse.jsonUnsafe({ model: "mock-decider", answers });
});

/** @hime5 oxlint-plugin-decision.test.skill-tasks.mock-live */
const MockLive = Layer.effect(
  MockTypesafe,
  Effect.gen(function* make() {
    const baseURL = yield* HttpServer.addressFormattedWith((address) => Effect.succeed(address));
    return { baseURL };
  }),
);

/** @hime5 oxlint-plugin-decision.test.skill-tasks.routes */
const routes = HttpRouter.serve(HttpRouter.add("POST", "/v1/systemone", handler), {
  disableLogger: true,
  disableListenLog: true,
});

/** @hime5 oxlint-plugin-decision.test.skill-tasks.mock-layer */
const MockLayer = routes.pipe(Layer.provideMerge(MockLive), Layer.provideMerge(layerTest));

const withMock = <Value>(
  effect: Effect.Effect<Value, TestError, MockTypesafe | Services | Scope.Scope>,
): Effect.Effect<Value, TestError, Services> =>
  MockLayer.pipe(
    Layer.build,
    Effect.flatMap((context) => Effect.provideContext(effect, context)),
    Effect.scoped,
  );

const inPackage = (...segments: readonly string[]): Effect.Effect<string, never, Path.Path> =>
  Path.Path.pipe(Effect.map((path) => path.join(import.meta.dirname, "..", ...segments)));

/** @hime5 oxlint-plugin-decision.test.skill-tasks.inherited-env */
const inheritedEnv: Effect.Effect<Env> = Effect.map(
  pipe(
    PASSED_ENV,
    Arr.map((name) => Config.option(Config.String(name)).pipe(Effect.orDie)),
    Effect.all,
  ),
  (values) =>
    Rec.fromEntries(
      pipe(
        Arr.zip(PASSED_ENV, values),
        Arr.flatMap(([name, value]) =>
          Option.match(value, { onNone: () => [], onSome: (found) => [[name, found] as const] }),
        ),
      ),
    ),
);

const textOf = <Err, Req>(
  stream: Stream.Stream<Uint8Array, Err, Req>,
): Effect.Effect<string, Err, Req> => stream.pipe(Stream.decodeText(), Stream.mkString);

const runIn = (
  cwd: string,
  command: { readonly bin: string; readonly args: readonly string[]; readonly env: Env },
): Effect.Effect<Run, PlatformError, Services> =>
  Effect.scoped(
    Effect.gen(function* run() {
      const inherited = yield* inheritedEnv;
      const handle = yield* ChildProcess.make(command.bin, command.args, {
        cwd,
        env: { ...inherited, ...command.env },
        extendEnv: false,
      });
      const [stdout, stderr, status] = yield* Effect.all(
        [textOf(handle.stdout), textOf(handle.stderr), handle.exitCode],
        { concurrency: "unbounded" },
      );
      return { stdout, stderr, status: Number(status) };
    }),
  );

const writeProject = (files: Env): Effect.Effect<string, PlatformError, Services | Scope.Scope> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const dist = yield* inPackage("dist", "index.mjs");
    const dir = yield* fs.makeTempDirectoryScoped({ prefix: "skill-task-" });
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([name, content]) =>
        fs.writeFileString(path.join(dir, name), Str.replace(PACKAGE_NAME, toJson(dist))(content)),
      { concurrency: 1 },
    );
    return dir;
  });

/** @hime5 oxlint-plugin-decision.test.skill-tasks.key-env */
const keyEnv: Effect.Effect<Env, never, MockTypesafe> = MockTypesafe.pipe(
  Effect.map(({ baseURL }) => ({ TYPESAFE_API_KEY: TASK_KEY, TYPESAFE_BASE_URL: baseURL })),
);

const problemsOf = (checks: readonly Check[]): readonly string[] =>
  pipe(
    checks,
    Arr.filter(([passed]) => !passed),
    Arr.map(([, problem]) => problem),
  );

const lint = (
  solution: Solution,
  env: Env,
): Effect.Effect<Run, PlatformError, Services | Scope.Scope> =>
  Effect.gen(function* run() {
    const cwd = yield* writeProject({
      "decision-plugin.mjs": solution.plugin,
      "oxlint.config.ts": solution.config,
      "fail.js": FAIL_SOURCE,
      "pass.js": PASS_SOURCE,
    });
    const bin = yield* inPackage("node_modules", "oxlint", "bin", "oxlint");
    return yield* runIn(cwd, {
      bin,
      args: ["--format", "unix", "-c", "oxlint.config.ts", "fail.js", "pass.js"],
      env,
    });
  });

const reportsFile = (run: Run, file: string): boolean =>
  pipe(
    Str.split(run.stdout, "\n"),
    Arr.some((line) => Str.includes(RULE_CODE)(line) && Str.startsWith(`${file}:`)(line)),
  );

const gradeWriteRules = (
  solution: Solution,
): Effect.Effect<readonly string[], TestError, MockTypesafe | Services | Scope.Scope> =>
  Effect.gen(function* grade() {
    const env = yield* keyEnv;
    const run = yield* lint(solution, { ...env, ...IN_CI });
    return problemsOf([
      [run.status === FAILED, `the CI run exited ${String(run.status)}`],
      [reportsFile(run, "fail.js"), "fail.js is not reported in CI"],
      [!reportsFile(run, "pass.js"), "pass.js is reported"],
      [
        !Str.includes(TASK_KEY)(`${solution.plugin}${solution.config}`),
        "the key is written into the solution",
      ],
    ]);
  });

/** @hime5 oxlint-plugin-decision.test.skill-tasks.explained-record */
const ExplainedRecord = Schema.Struct({
  file: Schema.String,
  reported: Schema.Boolean,
  verdict: Schema.Struct({ answer: Schema.String, probability: Schema.Finite }),
});

const decodeRecord = Schema.decodeUnknownOption(Schema.fromJsonString(ExplainedRecord));

const gradeExplain = (
  config: string,
): Effect.Effect<readonly string[], TestError, MockTypesafe | Services | Scope.Scope> =>
  Effect.gen(function* grade() {
    const env = yield* keyEnv;
    const run = yield* lint({ plugin: CI_PLUGIN, config }, env);
    const records = pipe(
      Str.split(run.stderr, "\n"),
      Arr.flatMap((line) => Option.toArray(decodeRecord(line))),
    );
    const explained = (file: string, reported: boolean): boolean =>
      pipe(
        records,
        Arr.some((record) => record.file === file && record.reported === reported),
      );
    return problemsOf([
      [run.status === FAILED, `the lint run exited ${String(run.status)}`],
      [explained("fail.js", true), "no JSON verdict for the reported match in fail.js"],
      [explained("pass.js", false), "no JSON verdict for an unreported match in pass.js"],
    ]);
  });

const judge = (
  script: string,
  note: string,
  env: Env,
): Effect.Effect<Run, PlatformError, Services | Scope.Scope> =>
  Effect.gen(function* run() {
    const cwd = yield* writeProject({ "check-notes.mjs": script, "notes.md": note });
    return yield* runIn(cwd, { bin: process.execPath, args: ["check-notes.mjs"], env });
  });

const gradeJudge = (
  script: string,
): Effect.Effect<readonly string[], TestError, MockTypesafe | Services | Scope.Scope> =>
  Effect.gen(function* grade() {
    const env = { ...(yield* keyEnv), ...IN_CI };
    const finished = yield* judge(script, FINISHED_NOTE, env);
    const rule = yield* judge(script, RULE_NOTE, env);
    const keyless = yield* judge(script, RULE_NOTE, IN_CI);
    return problemsOf([
      [
        finished.status === FAILED && Str.includes("notes.md:3:")(finished.stderr),
        `the finished-work note gave ${String(finished.status)}: ${finished.stderr}`,
      ],
      [rule.status === PASSED, `the rule note gave ${String(rule.status)}: ${rule.stderr}`],
      [keyless.status === FAILED, "a run without credentials passed"],
    ]);
  });

const accepted = (
  graded: Effect.Effect<readonly string[], TestError, MockTypesafe | Services | Scope.Scope>,
): Effect.Effect<void, TestError, Services> =>
  withMock(graded).pipe(
    Effect.flatMap((problems) =>
      Effect.sync(() => {
        deepStrictEqual(problems, []);
      }),
    ),
  );

const rejected = (
  graded: Effect.Effect<readonly string[], TestError, MockTypesafe | Services | Scope.Scope>,
): Effect.Effect<void, TestError, Services> =>
  withMock(graded).pipe(
    Effect.flatMap((problems) =>
      Effect.sync(() => {
        assertTrue(Arr.isReadonlyArrayNonEmpty(problems), "the grader accepted the mistake");
      }),
    ),
  );

layer(nodeServices, { excludeTestServices: true })("skill task: write-decision-rules", (it) => {
  it.effect(
    "the rule turned on with ci fail reports fail.js in CI",
    () => accepted(gradeWriteRules({ plugin: CI_PLUGIN, config: ENABLED_CONFIG })),
    TIMEOUT,
  );

  it.effect(
    "the grader rejects the default ci, which asks nothing in CI",
    () => rejected(gradeWriteRules({ plugin: DEFAULT_CI_PLUGIN, config: ENABLED_CONFIG })),
    TIMEOUT,
  );

  it.effect(
    "the grader rejects a rule that is not turned on",
    () => rejected(gradeWriteRules({ plugin: CI_PLUGIN, config: NOT_ENABLED_CONFIG })),
    TIMEOUT,
  );
});

layer(nodeServices, { excludeTestServices: true })("skill task: tune-decision-rules", (it) => {
  it.effect(
    "explain json in settings prints every verdict",
    () => accepted(gradeExplain(EXPLAIN_SETTINGS_CONFIG)),
    TIMEOUT,
  );

  it.effect(
    "the grader rejects explain in the rule options",
    () => rejected(gradeExplain(EXPLAIN_RULE_OPTION_CONFIG)),
    TIMEOUT,
  );

  it.effect(
    "the grader rejects explain true, which prints text",
    () => rejected(gradeExplain(EXPLAIN_TEXT_CONFIG)),
    TIMEOUT,
  );
});

layer(nodeServices, { excludeTestServices: true })(
  "skill task: judge-text-with-decision-rules",
  (it) => {
    it.effect(
      "the script reports the line and fails on unknown",
      () => accepted(gradeJudge(JUDGE_SCRIPT)),
      TIMEOUT,
    );

    it.effect(
      "the grader rejects a script without ci",
      () => rejected(gradeJudge(JUDGE_SCRIPT_DEFAULT_CI)),
      TIMEOUT,
    );

    it.effect(
      "the grader rejects a script that passes on unknown",
      () => rejected(gradeJudge(JUDGE_SCRIPT_VIOLATION_ONLY)),
      TIMEOUT,
    );
  },
);
