import { layerTest } from "@effect/platform-node/NodeHttpServer";
import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Config,
  Context,
  Effect,
  FileSystem,
  Function as Fn,
  Layer,
  Option,
  Path,
  Predicate,
  Record as Rec,
  Ref,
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

import type { createDecisionPlugin } from "./index.ts";

type DecisionPluginSetup = Parameters<typeof createDecisionPlugin>[0];

type DecisionRule = DecisionPluginSetup["rules"][number];

/** @hime5 oxlint-plugin-decision.test.failure.passed-env */
const PASSED_ENV: readonly string[] = [
  "PATH",
  "HOME",
  "HTTPS_PROXY",
  "https_proxy",
  "NO_PROXY",
  "no_proxy",
  "NODE_EXTRA_CA_CERTS",
  "NODE_USE_ENV_PROXY",
  "SSL_CERT_FILE",
  "NODE_V8_COVERAGE",
];

/** @hime5 oxlint-plugin-decision.test.failure.decision-plugins */
const DECISION_PLUGINS: readonly string[] = ["decision", "team"];

/** @hime5 oxlint-plugin-decision.test.failure.env */
type Env = Readonly<Record<string, string>>;

/** @hime5 oxlint-plugin-decision.test.failure.oxlint-run */
interface OxlintRun {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** @hime5 oxlint-plugin-decision.test.failure.oxlint-call */
interface OxlintCall {
  readonly cwd: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/** @hime5 oxlint-plugin-decision.test.failure.services */
type Services = FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner;

/** @hime5 oxlint-plugin-decision.test.failure.test-error */
type TestError =
  | PlatformError
  | Schema.SchemaError
  | Config.ConfigError
  | HttpServerError.ServeError;

/** @hime5 oxlint-plugin-decision.test.failure.data-first-arity */
const DATA_FIRST_ARITY = 2;
/** @hime5 oxlint-plugin-decision.test.failure.timeout */
const TIMEOUT = 120_000;
/** @hime5 oxlint-plugin-decision.test.failure.passed */
const PASSED = 0;
/** @hime5 oxlint-plugin-decision.test.failure.failed */
const FAILED = 1;
/** @hime5 oxlint-plugin-decision.test.failure.unauthorized-2 */
const UNAUTHORIZED = 401;
/** @hime5 oxlint-plugin-decision.test.failure.too-many-requests */
const TOO_MANY_REQUESTS = 429;
/** @hime5 oxlint-plugin-decision.test.failure.forbidden */
const FORBIDDEN = 403;
/** @hime5 oxlint-plugin-decision.test.failure.pii-marker */
const PII_MARKER = "user.email, user.phone";
/** @hime5 oxlint-plugin-decision.test.failure.marker-by-question */
const MARKER_BY_QUESTION: Readonly<Record<string, string>> = {
  "personal data": PII_MARKER,
  "reading or fetching data": "loaded",
  "language model": String.raw`refunds.\n\n`,
};
/** @hime5 oxlint-plugin-decision.test.failure.yes */
const YES = 0.95;
/** @hime5 oxlint-plugin-decision.test.failure.no */
const NO = 0.05;
/** @hime5 oxlint-plugin-decision.test.failure.no-hits */
const NO_HITS = 0;
/** @hime5 oxlint-plugin-decision.test.failure.first-hit */
const FIRST_HIT = 1;
/** @hime5 oxlint-plugin-decision.test.failure.function-key */
const FUNCTION_KEY = "\u0000function";
/** @hime5 oxlint-plugin-decision.test.failure.serialized-function */
const SERIALIZED_FUNCTION = /\{"\\u0000function":(?<source>"(?:[^"\\]|\\.)*")\}/u;
/** @hime5 oxlint-plugin-decision.test.failure.split-step */
const SPLIT_STEP = 2;
/** @hime5 oxlint-plugin-decision.test.failure.text-part */
const TEXT_PART = 0;
/** @hime5 oxlint-plugin-decision.test.failure.typesafe-default */
const TYPESAFE_DEFAULT = "typesafe/jev-latest";

const callRule: DecisionRule = {
  id: "any-call",
  target: "call",
  question: "Does this call write personal data to a log?",
  cutoffOffset: -0.1,
};

/** @hime5 oxlint-plugin-decision.test.failure.question-schema */
const QuestionSchema = Schema.Struct({
  type: Schema.String,
  instructions: Schema.String,
});

/** @hime5 oxlint-plugin-decision.test.failure.text-record */
const TextRecord = Schema.Record(Schema.String, Schema.String);

/** @hime5 oxlint-plugin-decision.test.failure.body-schema */
const BodySchema = Schema.Struct({
  model: Schema.String,
  state: Schema.Struct({
    snippets: TextRecord,
    contexts: Schema.optionalKey(TextRecord),
  }),
  questions: Schema.Record(Schema.String, QuestionSchema),
});

type Body = typeof BodySchema.Type;

/** @hime5 oxlint-plugin-decision.test.failure.logged-request */
interface LoggedRequest {
  readonly authorization: string;
  readonly body: Body;
}

/** @hime5 oxlint-plugin-decision.test.failure.mock-state */
interface MockState {
  readonly log: Ref.Ref<readonly LoggedRequest[]>;
  readonly hits: Ref.Ref<Readonly<Record<string, number>>>;
}

/** @hime5 oxlint-plugin-decision.test.failure.mock-shape */
interface MockShape extends MockState {
  readonly baseURL: string;
}

class MockTypesafe extends Context.Service<MockTypesafe, MockShape>()(
  "@r_masseater/oxlint-plugin-decision/failure.boundary.test/MockTypesafe",
) {}

const lookup = <Value>(
  record: Readonly<Record<string, Value>>,
  key: string,
): Option.Option<Value> => Option.fromUndefinedOr(record[key]);

const snippetOf = (body: Body, ref: string): string =>
  Option.getOrElse(lookup(body.state.snippets, ref), () => "");

const scoreFor = (question: string, snippet: string): number =>
  Arr.findFirst(Rec.toEntries(MARKER_BY_QUESTION), ([topic]) => Str.includes(topic)(question)).pipe(
    Option.filter(([, marker]) => Str.includes(marker)(snippet)),
    Option.match({ onNone: () => NO, onSome: () => YES }),
  );

const answer = (body: Body): unknown => {
  const answers = pipe(
    body.questions,
    Rec.map(({ instructions }, ref) => ({
      type: "noul",
      noul: scoreFor(instructions, snippetOf(body, ref)),
    })),
  );
  let model = "mock-decider";
  if (body.model === "jev-1.14.0") {
    model = "mock-second";
  }
  return {
    model,
    answers,
    usage: { input_tokens: NO_HITS, output_tokens: NO_HITS, cost: NO_HITS },
  };
};

/** @hime5 oxlint-plugin-decision.test.failure.unauthorized */
const unauthorized = HttpServerResponse.jsonUnsafe(
  { detail: { message: "bad key" } },
  { status: UNAUTHORIZED },
);

/** @hime5 oxlint-plugin-decision.test.failure.out-of-budget */
const outOfBudget = HttpServerResponse.jsonUnsafe(
  { detail: { message: "Workspace weekly budget of $5.00 exceeded." } },
  { status: FORBIDDEN },
);

const replyFor = (
  body: Body,
  token: string,
  hits: number,
): Effect.Effect<HttpServerResponse.HttpServerResponse> => {
  if (token === "slow") {
    return Effect.never;
  }
  if (token === "unauthorized") {
    return Effect.succeed(unauthorized);
  }
  if (token === "out-of-budget") {
    return Effect.succeed(outOfBudget);
  }
  if (token === "flaky" && hits === FIRST_HIT) {
    return Effect.succeed(
      HttpServerResponse.jsonUnsafe(
        {},
        { status: TOO_MANY_REQUESTS, headers: { "retry-after-ms": "10" } },
      ),
    );
  }
  return Effect.succeed(HttpServerResponse.jsonUnsafe(answer(body)));
};

const countHit = (state: MockState, token: string): Effect.Effect<number> =>
  Ref.modify(state.hits, (all) => {
    const next = Option.getOrElse(Rec.get(all, token), () => NO_HITS) + FIRST_HIT;
    return [next, { ...all, [token]: next }];
  });

const handler = (
  state: MockState,
): Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  HttpServerError.HttpServerError | Schema.SchemaError,
  HttpServerRequest.HttpServerRequest
> =>
  Effect.gen(function* handle() {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const json = yield* request.json;
    const body = yield* Schema.decodeUnknownEffect(BodySchema)(json);
    const authorization = Option.getOrElse(
      Option.fromUndefinedOr(request.headers["authorization"]),
      () => "",
    );
    const token = Str.replace("Bearer ", "")(authorization);
    yield* Ref.update(state.log, (log) => [...log, { authorization, body }]);
    return yield* Effect.flatMap(countHit(state, token), (hits) => replyFor(body, token, hits));
  });

/** @hime5 oxlint-plugin-decision.test.failure.mock-live */
const MockLive = Layer.effect(
  MockTypesafe,
  Effect.gen(function* make() {
    const log = yield* Ref.make<readonly LoggedRequest[]>([]);
    const hits = yield* Ref.make<Readonly<Record<string, number>>>({});
    const baseURL = yield* HttpServer.addressFormattedWith((address) => Effect.succeed(address));
    return { log, hits, baseURL };
  }),
);

/** @hime5 oxlint-plugin-decision.test.failure.routes */
const routes = Layer.unwrap(
  Effect.gen(function* serve() {
    const state = yield* MockTypesafe;
    return HttpRouter.serve(HttpRouter.add("POST", "/v1/systemone", handler(state)), {
      disableLogger: true,
      disableListenLog: true,
    });
  }),
);

/** @hime5 oxlint-plugin-decision.test.failure.mock-typesafe-layer */
const MockTypesafeLayer = routes.pipe(Layer.provideMerge(MockLive), Layer.provideMerge(layerTest));

const loggedRequests: Effect.Effect<readonly LoggedRequest[], never, MockTypesafe> = Effect.gen(
  function* logged() {
    const { log } = yield* MockTypesafe;
    return yield* Ref.get(log);
  },
);

const inPackage = (...segments: readonly string[]): Effect.Effect<string, never, Path.Path> =>
  Effect.gen(function* resolve() {
    const path = yield* Path.Path;
    return path.join(import.meta.dirname, "..", ...segments);
  });

/** @hime5 oxlint-plugin-decision.test.failure.plugin-path */
const pluginPath = inPackage("dist", "index.mjs");

const inheritedEnv: Effect.Effect<Readonly<Record<string, string>>> = Effect.map(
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

const runOxlint = ({
  cwd,
  args,
  env,
}: OxlintCall): Effect.Effect<OxlintRun, PlatformError, Services> =>
  Effect.scoped(
    Effect.gen(function* run() {
      const bin = yield* inPackage("node_modules", "oxlint", "bin", "oxlint");
      const inherited = yield* inheritedEnv;
      const handle = yield* ChildProcess.make(bin, args, {
        cwd,
        env: { ...inherited, ...env },
        extendEnv: false,
      });
      const [stdout, stderr, status] = yield* Effect.all(
        [textOf(handle.stdout), textOf(handle.stderr), handle.exitCode],
        { concurrency: "unbounded" },
      );
      return { stdout, stderr, status: Number(status) };
    }),
  );

const writeProject = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, PlatformError, Services | Scope.Scope> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const dir = yield* fs.makeTempDirectoryScoped({ prefix: "decision-" });
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([name, content]) => fs.writeFileString(path.join(dir, name), content),
      { concurrency: 1 },
    );
    return dir;
  });

const configSource = (config: object): string => `export default ${toJson(config)};\n`;

const ruleEntry = (options: object | undefined): unknown =>
  Option.match(Option.fromUndefinedOr(options), {
    onNone: () => "error",
    onSome: (value) => ["error", value],
  });

const withFunctions = (_key: string, value: unknown): unknown => {
  if (Predicate.isFunction(value)) {
    return { [FUNCTION_KEY]: String(value) };
  }
  return value;
};

const encodeSetup = Schema.encodeUnknownOption(
  Schema.fromJsonString(Schema.Unknown, { replacer: withFunctions }),
);

const decodeSource = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.String));

const restoreFunction = (part: string, position: number): string => {
  if (position % SPLIT_STEP === TEXT_PART) {
    return part;
  }
  return Option.getOrElse(decodeSource(part), () => part);
};

const setupSource = (setup: DecisionPluginSetup): string =>
  pipe(
    Option.getOrElse(encodeSetup(setup), () => "{}"),
    Str.split(SERIALIZED_FUNCTION),
    Arr.map(restoreFunction),
    Arr.join(""),
  );

const projectFilesFor: {
  (
    ruleOptions: Readonly<Record<string, object>>,
  ): (
    setup: DecisionPluginSetup,
  ) => Effect.Effect<Readonly<Record<string, string>>, never, Path.Path>;
  (
    setup: DecisionPluginSetup,
    ruleOptions: Readonly<Record<string, object>>,
  ): Effect.Effect<Readonly<Record<string, string>>, never, Path.Path>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (
    setup: DecisionPluginSetup,
    ruleOptions: Readonly<Record<string, object>>,
  ): Effect.Effect<Readonly<Record<string, string>>, never, Path.Path> =>
    pluginPath.pipe(
      Effect.map((plugin) => ({
        "plugin.mjs": `import { createDecisionPlugin } from ${toJson(plugin)};\n\nexport default createDecisionPlugin(${setupSource({ model: TYPESAFE_DEFAULT, ...setup })});\n`,
        "oxlint.config.ts": configSource({
          jsPlugins: ["./plugin.mjs"],
          rules: pipe(
            setup.rules,
            Arr.map(({ id }) => [`decision/${id}`, ruleEntry(ruleOptions[id])] as const),
            Rec.fromEntries,
          ),
        }),
      })),
    ),
);

const mockEnv = (
  token: string,
): Effect.Effect<Readonly<Record<string, string>>, never, MockTypesafe> =>
  MockTypesafe.pipe(
    Effect.map(({ baseURL }) => ({ TYPESAFE_API_KEY: token, TYPESAFE_BASE_URL: baseURL })),
  );

const decisionLines = (run: OxlintRun): readonly string[] =>
  pipe(
    Str.split(run.stdout, "\n"),
    Arr.filter((line) =>
      pipe(
        DECISION_PLUGINS,
        Arr.some((name) => Str.includes(`/${name}(`)(line)),
      ),
    ),
  );

/** @hime5 oxlint-plugin-decision.test.failure.project-run */
interface ProjectRun {
  readonly files: Env;
  readonly options: DecisionPluginSetup;
  readonly env: Env;
  readonly format?: string;
  readonly ruleOptions?: Readonly<Record<string, object>>;
}

const lintProject = ({
  files,
  options,
  env,
  format = "unix",
  ruleOptions,
}: ProjectRun): Effect.Effect<OxlintRun, PlatformError, Services> =>
  Effect.scoped(
    Effect.gen(function* lint() {
      const project = yield* projectFilesFor(options, ruleOptions ?? {});
      const cwd = yield* writeProject({ ...files, ...project });
      return yield* runOxlint({
        cwd,
        args: ["--format", format, "-c", "oxlint.config.ts", ...Rec.keys(files)],
        env,
      });
    }),
  );

const withMock = <Value>(
  effect: Effect.Effect<Value, TestError, MockTypesafe | Services>,
): Effect.Effect<Value, TestError, Services> =>
  MockTypesafeLayer.pipe(
    Layer.build,
    Effect.flatMap((context) => Effect.provideContext(effect, context)),
    Effect.scoped,
  );

const outputOf = (run: OxlintRun): string => `${run.stdout}${run.stderr}`;

/** @hime5 oxlint-plugin-decision.test.failure.source */
const SOURCE = "console.log(user.email, user.phone);\n";

/** @hime5 oxlint-plugin-decision.test.failure.reason */
const REASON = "http 401: bad key";

/** @hime5 oxlint-plugin-decision.test.failure.warnings */
const WARNINGS = 2;

/** @hime5 oxlint-plugin-decision.test.failure.short-timeout-ms */
const SHORT_TIMEOUT_MS = 1000;

/** @hime5 oxlint-plugin-decision.test.failure.late-files */
const LATE_FILES = 2;

/** @hime5 oxlint-plugin-decision.test.failure.files */
const FILES = 5;

const linesWith = (run: OxlintRun, text: string): readonly string[] =>
  pipe(Str.split(run.stderr, "\n"), Arr.filter(Str.includes(text)));

/** @hime5 oxlint-plugin-decision.test.failure.warns-once-and-passes */
const warnsOnceAndPasses = Effect.gen(function* test() {
  const env = yield* mockEnv("unauthorized");
  const run = yield* lintProject({
    files: { "log.js": SOURCE, "other.js": SOURCE },
    options: { rules: [callRule] },
    env,
  });
  strictEqual(run.status, PASSED, outputOf(run));
  deepStrictEqual(decisionLines(run), []);
  const warnings = linesWith(run, REASON);
  strictEqual(warnings.length, WARNINGS, run.stderr);
  deepStrictEqual(
    Arr.last(warnings),
    Option.some(`oxlint-plugin-decision: 2 files have questions without an answer: ${REASON}`),
  );
});

/** @hime5 oxlint-plugin-decision.test.failure.stops-asking */
const stopsAsking = Effect.gen(function* test() {
  const env = yield* mockEnv("slow");
  const files = Arr.makeBy(FILES, (index) => {
    const name = String(index);
    return [`${name}.js`, `console.log(user.email, user.phone, ${name});\n`] as const;
  });
  const run = yield* lintProject({
    files: Rec.fromEntries(files),
    options: { timeoutMs: SHORT_TIMEOUT_MS, rules: [callRule] },
    env,
  });
  strictEqual(run.status, PASSED, outputOf(run));
  strictEqual((yield* loggedRequests).length, LATE_FILES, outputOf(run));
  assertInclude(
    run.stderr,
    "oxlint-plugin-decision: 5 files have questions without an answer: timeout",
  );
});

/** @hime5 oxlint-plugin-decision.test.failure.fails-in-ci */
const failsInCi = Effect.gen(function* test() {
  const env = yield* mockEnv("unauthorized");
  const run = yield* lintProject({
    files: { "log.js": SOURCE },
    options: { ci: "fail", rules: [callRule] },
    env: { ...env, CI: "true" },
  });
  strictEqual(run.status, FAILED, outputOf(run));
  strictEqual(Str.includes(REASON)(run.stderr), false, run.stderr);
});

/** @hime5 oxlint-plugin-decision.test.failure.warns-in-ci-when-out-of-budget */
const warnsInCiWhenOutOfBudget = Effect.gen(function* test() {
  const env = yield* mockEnv("out-of-budget");
  const run = yield* lintProject({
    files: { "log.js": SOURCE },
    options: { ci: "fail", rules: [callRule] },
    env: { ...env, CI: "true" },
  });
  strictEqual(run.status, PASSED, outputOf(run));
  deepStrictEqual(decisionLines(run), []);
  assertInclude(run.stderr, "weekly budget");
});

/** @hime5 oxlint-plugin-decision.test.failure.explains-the-failure */
const explainsTheFailure = Effect.gen(function* test() {
  const env = yield* mockEnv("unauthorized");
  const run = yield* lintProject({
    files: { "log.js": SOURCE },
    options: { explain: "json", rules: [callRule] },
    env,
  });
  assertInclude(run.stderr, `"error":"${REASON}"`);
  assertInclude(run.stderr, '"reported":false');
});

/** @hime5 oxlint-plugin-decision.test.failure.rule-env */
const RULE_ENV = "DECISION_TEST_RULE_ENV";

/** @hime5 oxlint-plugin-decision.test.failure.switch-env */
const SWITCH_ENV = "OXLINT_PLUGIN_DECISION";

/** @hime5 oxlint-plugin-decision.test.failure.gated-rule */
const gatedRule: DecisionRule = { ...callRule, env: [RULE_ENV] };

/** @hime5 oxlint-plugin-decision.test.failure.skips-without-env */
const skipsWithoutEnv = Effect.gen(function* test() {
  const env = yield* mockEnv("unauthorized");
  const run = yield* lintProject({
    files: { "log.js": SOURCE },
    options: { rules: [gatedRule] },
    env,
  });
  strictEqual(run.status, PASSED, outputOf(run));
  strictEqual(Str.includes(REASON)(run.stderr), false, run.stderr);
});

/** @hime5 oxlint-plugin-decision.test.failure.runs-with-env */
const runsWithEnv = Effect.gen(function* test() {
  const env = yield* mockEnv("unauthorized");
  const run = yield* lintProject({
    files: { "log.js": SOURCE },
    options: { rules: [gatedRule] },
    env: { ...env, [RULE_ENV]: "1" },
  });
  assertInclude(run.stderr, REASON);
});

/** @hime5 oxlint-plugin-decision.test.failure.keeps-other-rules */
const keepsOtherRules = Effect.gen(function* test() {
  const env = yield* mockEnv("unauthorized");
  const run = yield* lintProject({
    files: { "log.js": SOURCE },
    options: { rules: [gatedRule, { ...callRule, id: "other-call" }] },
    env,
  });
  assertInclude(run.stderr, REASON);
});

/** @hime5 oxlint-plugin-decision.test.failure.switched-off */
const switchedOff = Effect.gen(function* test() {
  const env = yield* mockEnv("unauthorized");
  const run = yield* lintProject({
    files: { "log.js": SOURCE },
    options: { rules: [callRule] },
    env: { ...env, [SWITCH_ENV]: "off" },
  });
  strictEqual(run.status, PASSED, outputOf(run));
  strictEqual(Str.includes(REASON)(run.stderr), false, run.stderr);
  assertInclude(run.stderr, `${SWITCH_ENV} is off`);
});

layer(nodeServices, { excludeTestServices: true })(
  "a rule that needs an environment variable",
  (it) => {
    it.effect("is skipped while the variable is unset", () => withMock(skipsWithoutEnv), TIMEOUT);

    it.effect("runs once the variable is set", () => withMock(runsWithEnv), TIMEOUT);

    it.effect("leaves the other rules running", () => withMock(keepsOtherRules), TIMEOUT);
  },
);

layer(nodeServices, { excludeTestServices: true })("the plugin switch", (it) => {
  it.effect("asks no decision model when it is off", () => withMock(switchedOff), TIMEOUT);
});

layer(nodeServices, { excludeTestServices: true })("a failed decision request", (it) => {
  it.effect(
    "warns once for every file and lets the run pass",
    () => withMock(warnsOnceAndPasses),
    TIMEOUT,
  );

  it.effect(
    "asks nothing more after two files in a row got no answer in time",
    () => withMock(stopsAsking),
    TIMEOUT,
  );

  it.effect("fails the run in CI when ci is fail", () => withMock(failsInCi), TIMEOUT);

  it.effect(
    "only warns in CI when the provider budget is spent",
    () => withMock(warnsInCiWhenOutOfBudget),
    TIMEOUT,
  );

  it.effect("is explained with its reason", () => withMock(explainsTheFailure), TIMEOUT);
});
