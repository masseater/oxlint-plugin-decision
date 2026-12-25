import { layerTest } from "@effect/platform-node/NodeHttpServer";
import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/quinvaro";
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
  Order,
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

import type { DecisionPluginSetup, DecisionRule } from "#/decision/index.ts";

/** @hime5 oxlint-plugin-decision.test.selection.passed-env */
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

/** @hime5 oxlint-plugin-decision.test.selection.decision-plugins */
const DECISION_PLUGINS: readonly string[] = ["decision", "team"];

/** @hime5 oxlint-plugin-decision.test.selection.env */
type Env = Readonly<Record<string, string>>;

/** @hime5 oxlint-plugin-decision.test.selection.oxlint-run */
interface OxlintRun {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** @hime5 oxlint-plugin-decision.test.selection.oxlint-call */
interface OxlintCall {
  readonly cwd: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/** @hime5 oxlint-plugin-decision.test.selection.services */
type Services = FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner;

/** @hime5 oxlint-plugin-decision.test.selection.test-error */
type TestError =
  | PlatformError
  | Schema.SchemaError
  | Config.ConfigError
  | HttpServerError.ServeError;

/** @hime5 oxlint-plugin-decision.test.selection.data-first-arity */
const DATA_FIRST_ARITY = 2;
/** @hime5 oxlint-plugin-decision.test.selection.data-first-arity-3 */
const DATA_FIRST_ARITY_3 = 3;
/** @hime5 oxlint-plugin-decision.test.selection.timeout */
const TIMEOUT = 120_000;
/** @hime5 oxlint-plugin-decision.test.selection.passed */
const PASSED = 0;
/** @hime5 oxlint-plugin-decision.test.selection.unauthorized-2 */
const UNAUTHORIZED = 401;
/** @hime5 oxlint-plugin-decision.test.selection.too-many-requests */
const TOO_MANY_REQUESTS = 429;
/** @hime5 oxlint-plugin-decision.test.selection.forbidden */
const FORBIDDEN = 403;
/** @hime5 oxlint-plugin-decision.test.selection.pii-marker */
const PII_MARKER = "user.email, user.phone";
/** @hime5 oxlint-plugin-decision.test.selection.marker-by-question */
const MARKER_BY_QUESTION: Readonly<Record<string, string>> = {
  "personal data": PII_MARKER,
  "reading or fetching data": "loaded",
  "language model": String.raw`refunds.\n\n`,
};
/** @hime5 oxlint-plugin-decision.test.selection.yes */
const YES = 0.95;
/** @hime5 oxlint-plugin-decision.test.selection.no */
const NO = 0.05;
/** @hime5 oxlint-plugin-decision.test.selection.sure */
const SURE = 0.99;
/** @hime5 oxlint-plugin-decision.test.selection.no-hits */
const NO_HITS = 0;
/** @hime5 oxlint-plugin-decision.test.selection.first-hit */
const FIRST_HIT = 1;
/** @hime5 oxlint-plugin-decision.test.selection.unknown-choice */
const UNKNOWN_CHOICE = "unknown";
/** @hime5 oxlint-plugin-decision.test.selection.function-key */
const FUNCTION_KEY = "\u0000function";
/** @hime5 oxlint-plugin-decision.test.selection.serialized-function */
const SERIALIZED_FUNCTION = /\{"\\u0000function":(?<source>"(?:[^"\\]|\\.)*")\}/u;
/** @hime5 oxlint-plugin-decision.test.selection.split-step */
const SPLIT_STEP = 2;
/** @hime5 oxlint-plugin-decision.test.selection.text-part */
const TEXT_PART = 0;
/** @hime5 oxlint-plugin-decision.test.selection.typesafe-default */
const TYPESAFE_DEFAULT = "typesafe/jev-latest";

const callRule: DecisionRule = {
  id: "any-call",
  target: "call",
  question: "Does this call write personal data to a log?",
  cutoffOffset: -0.1,
};

/** @hime5 oxlint-plugin-decision.test.selection.question-schema */
const QuestionSchema = Schema.Struct({
  type: Schema.String,
  instructions: Schema.String,
  criteria: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});

/** @hime5 oxlint-plugin-decision.test.selection.text-record */
const TextRecord = Schema.Record(Schema.String, Schema.String);

/** @hime5 oxlint-plugin-decision.test.selection.body-schema */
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

/** @hime5 oxlint-plugin-decision.test.selection.logged-request */
interface LoggedRequest {
  readonly authorization: string;
  readonly body: Body;
}

/** @hime5 oxlint-plugin-decision.test.selection.mock-state */
interface MockState {
  readonly log: Ref.Ref<readonly LoggedRequest[]>;
  readonly hits: Ref.Ref<Readonly<Record<string, number>>>;
}

/** @hime5 oxlint-plugin-decision.test.selection.mock-shape */
interface MockShape extends MockState {
  readonly baseURL: string;
}

class MockTypesafe extends Context.Service<MockTypesafe, MockShape>()(
  "@r_masseater/oxlint-plugin-decision/selection.boundary.test/MockTypesafe",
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

/** @hime5 oxlint-plugin-decision.test.selection.unauthorized */
const unauthorized = HttpServerResponse.jsonUnsafe(
  { detail: { message: "bad key" } },
  { status: UNAUTHORIZED },
);

/** @hime5 oxlint-plugin-decision.test.selection.out-of-budget */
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

/** @hime5 oxlint-plugin-decision.test.selection.mock-live */
const MockLive = Layer.effect(
  MockTypesafe,
  Effect.gen(function* make() {
    const log = yield* Ref.make<readonly LoggedRequest[]>([]);
    const hits = yield* Ref.make<Readonly<Record<string, number>>>({});
    const baseURL = yield* HttpServer.addressFormattedWith((address) => Effect.succeed(address));
    return { log, hits, baseURL };
  }),
);

/** @hime5 oxlint-plugin-decision.test.selection.routes */
const routes = Layer.unwrap(
  Effect.gen(function* serve() {
    const state = yield* MockTypesafe;
    return HttpRouter.serve(HttpRouter.add("POST", "/v1/systemone", handler(state)), {
      disableLogger: true,
      disableListenLog: true,
    });
  }),
);

/** @hime5 oxlint-plugin-decision.test.selection.mock-typesafe-layer */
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

/** @hime5 oxlint-plugin-decision.test.selection.plugin-path */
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

/** @hime5 oxlint-plugin-decision.test.selection.project-run */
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

/** @hime5 oxlint-plugin-decision.test.selection.string-select */
const STRING_SELECT: object = { select: "console" };

/** @hime5 oxlint-plugin-decision.test.selection.function-rule */
const functionRule: DecisionRule = {
  id: "any-function",
  target: "function",
  question: "Does this function log personal data?",
  cutoffOffset: -0.1,
};

/** @hime5 oxlint-plugin-decision.test.selection.named-source */
const NAMED = pipe(
  [
    "function computeTotal() { return 1; }",
    "const computeTax = () => 2;",
    "const handlers = { computeFee() { return 3; } };",
    "class Cart { computeSum() { return 4; } }",
    "function save() { return 5; }",
    "[1].map(() => 6);",
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 oxlint-plugin-decision.test.selection.commented-source */
const COMMENTED = pipe(
  [
    "/** Logs the user. */",
    "export function first() { console.log(user.email, user.phone); }",
    "",
    "function second() { return 2; }",
    "// Adds one.",
    "// Always.",
    "const third = (x) => x + 1;",
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 oxlint-plugin-decision.test.selection.sent-snippets */
const sentSnippets = loggedRequests.pipe(
  Effect.map((requests) =>
    pipe(
      requests,
      Arr.flatMap(({ body }) => Rec.values(body.state.snippets)),
      (sorted) => Arr.sort(sorted, Order.String),
    ),
  ),
);

/** @hime5 oxlint-plugin-decision.test.selection.by-name */
const byName = Effect.gen(function* test() {
  const env = yield* mockEnv("test-key");
  const run = yield* lintProject({
    files: { "names.js": NAMED },
    options: {
      rules: [
        {
          ...functionRule,
          select: (_node, { name = "" }): boolean => /\bcompute/u.test(name),
        },
      ],
    },
    env,
  });
  strictEqual(run.status, PASSED, outputOf(run));
  const snippets = yield* sentSnippets;
  deepStrictEqual(snippets, [
    "computeFee() { return 3; }",
    "computeSum() { return 4; }",
    "computeTax = () => 2",
    "function computeTotal() { return 1; }",
  ]);
});

/** @hime5 oxlint-plugin-decision.test.selection.by-callee */
const byCallee = Effect.gen(function* test() {
  const env = yield* mockEnv("test-key");
  yield* lintProject({
    files: { "calls.js": "console.log(user.email, user.phone);\nlogger.log(1);\nrun();\n" },
    options: {
      rules: [
        {
          ...callRule,
          select: (node): boolean =>
            node.type === "CallExpression" &&
            node.callee.type === "MemberExpression" &&
            node.callee.object.type === "Identifier" &&
            node.callee.object.name === "console",
        },
      ],
    },
    env,
  });
  const snippets = yield* sentSnippets;
  deepStrictEqual(snippets, ["console.log(user.email, user.phone)"]);
});

/** @hime5 oxlint-plugin-decision.test.selection.by-element */
const byElement = Effect.gen(function* test() {
  const env = yield* mockEnv("test-key");
  yield* lintProject({
    files: { "view.jsx": "const a = <Button>Hi</Button>;\nconst b = <div>Hi</div>;\n" },
    options: {
      rules: [
        {
          ...callRule,
          target: "jsx",
          select: (_node, { name = "" }): boolean => /[A-Z]/u.test(name),
        },
      ],
    },
    env,
  });
  const snippets = yield* sentSnippets;
  deepStrictEqual(snippets, ["<Button>Hi</Button>"]);
});

/** @hime5 oxlint-plugin-decision.test.selection.with-comment */
const withComment = Effect.gen(function* test() {
  const env = yield* mockEnv("test-key");
  const run = yield* lintProject({
    files: { "commented.js": COMMENTED },
    options: {
      rules: [{ ...functionRule, context: { scope: "comment" }, message: "Short message." }],
    },
    env,
  });
  const snippets = yield* sentSnippets;
  deepStrictEqual(snippets, [
    "/** Logs the user. */\nexport function first() { console.log(user.email, user.phone); }",
    "// Adds one.\n// Always.\nconst third = (x) => x + 1",
  ]);
  deepStrictEqual(
    pipe(
      decisionLines(run),
      Arr.map((line) => Str.replace(/^.*\): /u, "")(line)),
    ),
    ["Short message. [Error/decision(any-function)]"],
  );
});

/** @hime5 oxlint-plugin-decision.test.selection.refuses-non-function */
const refusesNonFunction = Effect.gen(function* test() {
  const run = yield* lintProject({
    files: { "pass.js": "ok();\n" },
    options: { rules: [{ ...callRule, ...STRING_SELECT }] },
    env: {},
    format: "default",
  });
  strictEqual(run.status === PASSED, false);
  assertInclude(outputOf(run), "select");
});

layer(nodeServices, { excludeTestServices: true })("choosing what to ask about", (it) => {
  it.effect(
    "asks only about functions the selector picks by name",
    () => withMock(byName),
    TIMEOUT,
  );

  it.effect(
    "asks only about calls the selector picks from the AST",
    () => withMock(byCallee),
    TIMEOUT,
  );

  it.effect(
    "asks only about elements the selector picks by tag",
    () => withMock(byElement),
    TIMEOUT,
  );

  it.effect(
    "sends the comment above a match and skips matches without one",
    () => withMock(withComment),
    TIMEOUT,
  );

  it.effect("refuses a select that is not a function", () => refusesNonFunction, TIMEOUT);
});
