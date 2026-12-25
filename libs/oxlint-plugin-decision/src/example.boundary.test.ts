import { layerTest } from "@effect/platform-node/NodeHttpServer";
import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { assert, layer } from "@effect/vitest";
import { localStore } from "@r_masseater/node-repo/local-state";
import {
  Array as Arr,
  Boolean as Bool,
  Config,
  Context,
  Effect,
  FileSystem,
  Function as Fn,
  Layer,
  Option,
  Path,
  Record as Rec,
  Ref,
  Schema,
  Stream,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError, Scope } from "effect";
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import type { HttpServerError } from "effect/http";
import { KeyValueStore } from "effect/persistence";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process";

import { OFF_IN_CI, PREFIX } from "#/decision/index.ts";

import {
  EXAMPLE_FAIL_JS,
  EXAMPLE_OXLINT_CONFIG_TS,
  EXAMPLE_PASS_JS,
  EXAMPLE_PLUGIN_MJS,
  DECISION_PLUGINS,
  PASSED_ENV,
} from "./example.test.fixture.ts";

const inAnswers =
  (cwd: string) =>
  <Value, Failure>(
    use: (store: KeyValueStore.KeyValueStore) => Effect.Effect<Value, Failure>,
  ): Effect.Effect<Value> =>
    KeyValueStore.KeyValueStore.pipe(
      Effect.flatMap(use),
      Effect.provide([localStore({ in: `${cwd}/node_modules/.cache/${PREFIX}`, name: "answers" })]),
      Effect.orDie,
    );

/** @hime5 oxlint-plugin-decision.test.example.env */
type Env = Readonly<Record<string, string>>;

/** @hime5 oxlint-plugin-decision.test.example.oxlint-run */
interface OxlintRun {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** @hime5 oxlint-plugin-decision.test.example.oxlint-call */
interface OxlintCall {
  readonly cwd: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/** @hime5 oxlint-plugin-decision.test.example.services */
type Services = FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner;

/** @hime5 oxlint-plugin-decision.test.example.test-error */
type TestError =
  | PlatformError.PlatformError
  | Schema.SchemaError
  | Config.ConfigError
  | HttpServerError.ServeError;

/** @hime5 oxlint-plugin-decision.test.example.timeout */
const TIMEOUT = 120_000;
/** @hime5 oxlint-plugin-decision.test.example.passed */
const PASSED = 0;
/** @hime5 oxlint-plugin-decision.test.example.failed */
const FAILED = 1;
/** @hime5 oxlint-plugin-decision.test.example.unauthorized-2 */
const UNAUTHORIZED = 401;
/** @hime5 oxlint-plugin-decision.test.example.too-many-requests */
const TOO_MANY_REQUESTS = 429;
/** @hime5 oxlint-plugin-decision.test.example.forbidden */
const FORBIDDEN = 403;
/** @hime5 oxlint-plugin-decision.test.example.data-first-arity-3 */
const DATA_FIRST_ARITY_3 = 3;
/** @hime5 oxlint-plugin-decision.test.example.pii-marker */
const PII_MARKER = "user.email, user.phone";
/** @hime5 oxlint-plugin-decision.test.example.marker-by-question */
const MARKER_BY_QUESTION: Readonly<Record<string, string>> = {
  "personal data": PII_MARKER,
  "reading or fetching data": "loaded",
  "language model": String.raw`refunds.\n\n`,
};
/** @hime5 oxlint-plugin-decision.test.example.yes */
const YES = 0.95;
/** @hime5 oxlint-plugin-decision.test.example.no */
const NO = 0.05;
/** @hime5 oxlint-plugin-decision.test.example.sure */
const SURE = 0.99;
/** @hime5 oxlint-plugin-decision.test.example.no-hits */
const NO_HITS = 0;
/** @hime5 oxlint-plugin-decision.test.example.first-hit */
const FIRST_HIT = 1;
/** @hime5 oxlint-plugin-decision.test.example.unknown-choice */
const UNKNOWN_CHOICE = "unknown";

/** @hime5 oxlint-plugin-decision.test.example.question-schema */
const QuestionSchema = Schema.Struct({
  type: Schema.String,
  instructions: Schema.String,
  criteria: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});

/** @hime5 oxlint-plugin-decision.test.example.text-record */
const TextRecord = Schema.Record(Schema.String, Schema.String);

/** @hime5 oxlint-plugin-decision.test.example.body-schema */
const BodySchema = Schema.Struct({
  model: Schema.String,
  state: Schema.Struct({
    snippets: TextRecord,
    contexts: Schema.optionalKey(TextRecord),
  }),
  questions: Schema.Record(Schema.String, QuestionSchema),
});

type Body = typeof BodySchema.Type;
type Question = typeof QuestionSchema.Type;

/** @hime5 oxlint-plugin-decision.test.example.logged-request */
interface LoggedRequest {
  readonly authorization: string;
  readonly body: Body;
}

/** @hime5 oxlint-plugin-decision.test.example.mock-state */
interface MockState {
  readonly log: Ref.Ref<readonly LoggedRequest[]>;
  readonly hits: Ref.Ref<Readonly<Record<string, number>>>;
}

/** @hime5 oxlint-plugin-decision.test.example.mock-shape */
interface MockShape extends MockState {
  readonly baseURL: string;
}

class MockTypesafe extends Context.Service<MockTypesafe, MockShape>()(
  "@r_masseater/oxlint-plugin-decision/example.boundary.test/MockTypesafe",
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

const labelAnswer = (body: Body, ref: string, question: Question): unknown => {
  const labels = Option.fromUndefinedOr(question.criteria).pipe(
    Option.getOrElse(() => ({})),
    Rec.keys,
  );
  const flagged = scoreFor(question.instructions, snippetOf(body, ref)) === YES;
  const choice = Option.getOrElse(
    Bool.match(flagged, { onTrue: () => Arr.last(labels), onFalse: () => Arr.head(labels) }),
    () => UNKNOWN_CHOICE,
  );
  return { type: "choice", choice, probabilities: { [choice]: SURE } };
};

const answerOf =
  (body: Body) =>
  ([ref, question]: readonly [string, Body["questions"][string]]): readonly [string, unknown][] => {
    if (question.type !== "choice") {
      return [[ref, { type: "noul", noul: scoreFor(question.instructions, snippetOf(body, ref)) }]];
    }
    return [[ref, labelAnswer(body, ref, question)]];
  };

const answer: {
  (token: string, hits: number): (body: Body) => unknown;
  (body: Body, token: string, hits: number): unknown;
} = Fn.dual(DATA_FIRST_ARITY_3, (body: Body, _token: string, _hits: number): unknown => {
  const answers = Rec.fromEntries(
    pipe(
      Rec.toEntries(body.questions),
      Arr.flatMap((entry) => answerOf(body)(entry)),
    ),
  );
  let model = "mock-decider";
  if (body.model === "jev-1.2") {
    model = "mock-second";
  }
  return {
    model,
    answers,
    usage: { input_tokens: NO_HITS, output_tokens: NO_HITS, cost: NO_HITS },
  };
});

/** @hime5 oxlint-plugin-decision.test.example.unauthorized */
const unauthorized = HttpServerResponse.jsonUnsafe(
  { detail: { message: "bad key" } },
  { status: UNAUTHORIZED },
);

/** @hime5 oxlint-plugin-decision.test.example.out-of-budget */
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
  return Effect.succeed(HttpServerResponse.jsonUnsafe(answer(body, token, hits)));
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

/** @hime5 oxlint-plugin-decision.test.example.mock-live */
const MockLive = Layer.effect(
  MockTypesafe,
  Effect.gen(function* make() {
    const log = yield* Ref.make<readonly LoggedRequest[]>([]);
    const hits = yield* Ref.make<Readonly<Record<string, number>>>({});
    const baseURL = yield* HttpServer.addressFormattedWith((address) => Effect.succeed(address));
    return { log, hits, baseURL };
  }),
);

/** @hime5 oxlint-plugin-decision.test.example.routes */
const routes = Layer.unwrap(
  Effect.gen(function* serve() {
    const state = yield* MockTypesafe;
    return HttpRouter.serve(HttpRouter.add("POST", "/v1/systemone", handler(state)), {
      disableLogger: true,
      disableListenLog: true,
    });
  }),
);

/** @hime5 oxlint-plugin-decision.test.example.mock-typesafe-layer */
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

/** @hime5 oxlint-plugin-decision.test.example.plugin-path */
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
}: OxlintCall): Effect.Effect<OxlintRun, PlatformError.PlatformError, Services> =>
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
): Effect.Effect<string, PlatformError.PlatformError, Services | Scope.Scope> =>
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

/** @hime5 oxlint-plugin-decision.test.example.span */
const Span = Schema.Struct({
  offset: Schema.Finite,
  line: Schema.Finite,
  column: Schema.Finite,
  length: Schema.Finite,
});

/** @hime5 oxlint-plugin-decision.test.example.diagnostic */
const Diagnostic = Schema.Struct({
  code: Schema.String,
  message: Schema.String,
  labels: Schema.Array(Schema.Struct({ span: Span })),
});

/** @hime5 oxlint-plugin-decision.test.example.report */
const Report = Schema.fromJsonString(Schema.Struct({ diagnostics: Schema.Array(Diagnostic) }));

type OxlintDiagnostic = typeof Diagnostic.Type;
type OxlintSpan = typeof Span.Type;

const diagnosticsOf = (
  run: OxlintRun,
): Effect.Effect<readonly OxlintDiagnostic[], Schema.SchemaError> =>
  Schema.decodeEffect(Report)(run.stdout).pipe(
    Effect.map(({ diagnostics }) =>
      pipe(
        diagnostics,
        Arr.filter((diagnostic) =>
          pipe(
            DECISION_PLUGINS,
            Arr.some((name) => Str.startsWith(`${name}(`)(diagnostic.code)),
          ),
        ),
      ),
    ),
  );

const firstSpan = (diagnostic: OxlintDiagnostic): OxlintSpan =>
  Option.getOrThrow(Arr.head(diagnostic.labels)).span;

const encodeJsonString = Schema.encodeEffect(Schema.fromJsonString(Schema.String));

const writeExampleProject: Effect.Effect<
  string,
  PlatformError.PlatformError | Schema.SchemaError,
  Services | Scope.Scope
> = Effect.gen(function* write() {
  const dist = yield* pluginPath;
  const distLiteral = yield* encodeJsonString(dist);
  return yield* writeProject({
    "fail.js": EXAMPLE_FAIL_JS,
    "pass.js": EXAMPLE_PASS_JS,
    "oxlint.config.ts": EXAMPLE_OXLINT_CONFIG_TS,
    "plugin.mjs": Str.replace(
      '"@r_masseater/oxlint-plugin-decision"',
      distLiteral,
    )(EXAMPLE_PLUGIN_MJS),
  });
});

const lintExampleIn = (
  cwd: string,
  env: Env,
  format: string,
): Effect.Effect<OxlintRun, PlatformError.PlatformError, Services> =>
  runOxlint({
    cwd,
    args: ["--format", format, "-c", "oxlint.config.ts", "."],
    env,
  });

const lintExample = (
  env: Env,
  format: string,
): Effect.Effect<OxlintRun, PlatformError.PlatformError | Schema.SchemaError, Services> =>
  Effect.scoped(
    Effect.gen(function* lint() {
      const cwd = yield* writeExampleProject;
      return yield* lintExampleIn(cwd, env, format);
    }),
  );

const modelOf = (request: LoggedRequest): string => request.body.model;

const withMock = <Value>(
  effect: Effect.Effect<Value, TestError, MockTypesafe | Services | Scope.Scope>,
): Effect.Effect<Value, TestError, Services> =>
  MockTypesafeLayer.pipe(
    Layer.build,
    Effect.flatMap((context) => Effect.provideContext(effect, context)),
    Effect.scoped,
  );

const outputOf = (run: OxlintRun): string => `${run.stdout}${run.stderr}`;

/** @hime5 oxlint-plugin-decision.test.example.two */
const TWO = 2;

/** @hime5 oxlint-plugin-decision.test.example.four */
const FOUR = 4;

/** @hime5 oxlint-plugin-decision.test.example.signature-line */
const SIGNATURE_LINE = 3;

/** @hime5 oxlint-plugin-decision.test.example.call-line */
const CALL_LINE = 5;

/** @hime5 oxlint-plugin-decision.test.example.rule-ids */
const RULE_IDS = ["no-pii-in-logs", "name-matches-behavior", "no-prompt-injection"] as const;

/** @hime5 oxlint-plugin-decision.test.example.signature */
const SIGNATURE = "async function getUser(id) {";

/** @hime5 oxlint-plugin-decision.test.example.pii-call */
const PII_CALL = 'console.log("loaded", user.email, user.phone)';

/** @hime5 oxlint-plugin-decision.test.example.pii-line */
const PII_LINE =
  "fail.js:5:3: [no-pii-in-logs] typesafe/mock-decider answered yes (0.95 >= 0.80): Does this call write personal data, such as an email or phone number, to a log or console? [Error/team(no-pii-in-logs)]";

/** @hime5 oxlint-plugin-decision.test.example.first-run */
const firstRun = Effect.gen(function* run() {
  const root = yield* writeExampleProject;
  const env = yield* mockEnv("test-key");
  return { root, env, run: yield* lintExampleIn(root, env, "unix") };
});

/** @hime5 oxlint-plugin-decision.test.example.reports-yes */
const reportsYes = Effect.gen(function* test() {
  const { run } = yield* firstRun;
  assert.strictEqual(run.status, FAILED, outputOf(run));
  assert.include(pipe(decisionLines(run), Arr.join("\n")), PII_LINE);
  assert.deepStrictEqual(
    pipe(
      RULE_IDS,
      Arr.filter((id) => !Str.includes(`[${id}]`)(run.stdout)),
    ),
    [],
  );
  assert.deepStrictEqual(
    pipe(
      decisionLines(run),
      Arr.filter((line) => !Str.startsWith("fail.js")(line)),
    ),
    [],
  );
});

/** @hime5 oxlint-plugin-decision.test.example.one-request-per-file */
const oneRequestPerFile = Effect.gen(function* test() {
  yield* firstRun;
  const requests = yield* loggedRequests;
  assert.deepStrictEqual(
    pipe(
      requests,
      Arr.map(({ authorization }) => authorization),
    ),
    ["Bearer test-key", "Bearer test-key"],
  );
  assert.deepStrictEqual(
    pipe(
      requests,
      Arr.map((request) => modelOf(request)),
    ),
    ["jev-latest", "jev-latest"],
  );
});

const corruptCache = (root: string): Effect.Effect<void> =>
  inAnswers(root)((store) =>
    Effect.gen(function* corrupt() {
      const keys = yield* store.keys;
      yield* Effect.forEach(keys, (key) => store.set(key, "{}"), {
        concurrency: 1,
        discard: true,
      });
    }),
  );

/** @hime5 oxlint-plugin-decision.test.example.caches-answers */
const cachesAnswers = Effect.gen(function* test() {
  const { root, env, run } = yield* firstRun;
  const cached = yield* lintExampleIn(root, env, "unix");
  assert.strictEqual((yield* loggedRequests).length, TWO);
  assert.deepStrictEqual(decisionLines(cached), decisionLines(run));
  yield* corruptCache(root);
  const reasked = yield* lintExampleIn(root, env, "unix");
  assert.strictEqual((yield* loggedRequests).length, FOUR);
  assert.deepStrictEqual(decisionLines(reasked), decisionLines(run));
});

const lengthOnLine = (
  spans: readonly { readonly line: number; readonly length: number }[],
  line: number,
): Option.Option<number> =>
  Arr.findFirst(spans, (span) => span.line === line).pipe(Option.map(({ length }) => length));

/** @hime5 oxlint-plugin-decision.test.example.underlines */
const underlines = Effect.gen(function* test() {
  const { root, env } = yield* firstRun;
  const run = yield* lintExampleIn(root, env, "json");
  const diagnostics = yield* diagnosticsOf(run);
  const spans = pipe(
    diagnostics,
    Arr.map((diagnostic) => firstSpan(diagnostic)),
  );
  assert.deepStrictEqual(
    [lengthOnLine(spans, SIGNATURE_LINE), lengthOnLine(spans, CALL_LINE)],
    [Option.some(SIGNATURE.length), Option.some(PII_CALL.length)],
  );
});

/** @hime5 oxlint-plugin-decision.test.example.off-in-ci */
const offInCi = Effect.gen(function* test() {
  const run = yield* lintExample({ CI: "1" }, "unix");
  assert.strictEqual(run.status, PASSED, outputOf(run));
  assert.include(run.stderr, OFF_IN_CI);
  assert.deepStrictEqual(decisionLines(run), []);
});

/** @hime5 oxlint-plugin-decision.test.example.skips-outside-ci */
const skipsOutsideCi = Effect.gen(function* test() {
  const run = yield* lintExample({}, "unix");
  assert.strictEqual(run.status, PASSED, outputOf(run));
  assert.include(run.stderr, "TYPESAFE_API_KEY is not set, skipping typesafe models");
  assert.deepStrictEqual(decisionLines(run), []);
});

layer(nodeServices, { excludeTestServices: true })("the example project", (it) => {
  it.effect("reports each rule the model answered yes to", () => withMock(reportsYes), TIMEOUT);

  it.effect(
    "sends one request per file with the key and default model",
    () => withMock(oneRequestPerFile),
    TIMEOUT,
  );

  it.effect(
    "answers a second run from the cache and re-asks a malformed entry",
    () => withMock(cachesAnswers),
    TIMEOUT,
  );

  it.effect(
    "underlines a function's signature and a call's whole expression",
    () => withMock(underlines),
    TIMEOUT,
  );

  it.effect("asks no model by default under CI", () => offInCi, TIMEOUT);

  it.effect("warns and skips when the key is missing outside CI", () => skipsOutsideCi, TIMEOUT);
});
