import { layerTest } from "@effect/platform-node/NodeHttpServer";
import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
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

/** @hime5 oxlint-plugin-decision.test.answer.passed-env */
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

/** @hime5 oxlint-plugin-decision.test.answer.decision-plugins */
const DECISION_PLUGINS: readonly string[] = ["decision", "team"];

/** @hime5 oxlint-plugin-decision.test.answer.env */
type Env = Readonly<Record<string, string>>;

/** @hime5 oxlint-plugin-decision.test.answer.oxlint-run */
interface OxlintRun {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** @hime5 oxlint-plugin-decision.test.answer.oxlint-call */
interface OxlintCall {
  readonly cwd: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/** @hime5 oxlint-plugin-decision.test.answer.services */
type Services = FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner;

/** @hime5 oxlint-plugin-decision.test.answer.test-error */
type TestError =
  | PlatformError
  | Schema.SchemaError
  | Config.ConfigError
  | HttpServerError.ServeError;

/** @hime5 oxlint-plugin-decision.test.answer.data-first-arity */
const DATA_FIRST_ARITY = 2;
/** @hime5 oxlint-plugin-decision.test.answer.data-first-arity-3 */
const DATA_FIRST_ARITY_3 = 3;
/** @hime5 oxlint-plugin-decision.test.answer.timeout */
const TIMEOUT = 120_000;
/** @hime5 oxlint-plugin-decision.test.answer.unauthorized-2 */
const UNAUTHORIZED = 401;
/** @hime5 oxlint-plugin-decision.test.answer.too-many-requests */
const TOO_MANY_REQUESTS = 429;
/** @hime5 oxlint-plugin-decision.test.answer.forbidden */
const FORBIDDEN = 403;
/** @hime5 oxlint-plugin-decision.test.answer.pii-marker */
const PII_MARKER = "user.email, user.phone";
/** @hime5 oxlint-plugin-decision.test.answer.marker-by-question */
const MARKER_BY_QUESTION: Readonly<Record<string, string>> = {
  "personal data": PII_MARKER,
  "reading or fetching data": "loaded",
  "language model": String.raw`refunds.\n\n`,
};
/** @hime5 oxlint-plugin-decision.test.answer.yes */
const YES = 0.95;
/** @hime5 oxlint-plugin-decision.test.answer.no */
const NO = 0.05;
/** @hime5 oxlint-plugin-decision.test.answer.sure */
const SURE = 0.99;
/** @hime5 oxlint-plugin-decision.test.answer.no-hits */
const NO_HITS = 0;
/** @hime5 oxlint-plugin-decision.test.answer.first-hit */
const FIRST_HIT = 1;
/** @hime5 oxlint-plugin-decision.test.answer.unknown-choice */
const UNKNOWN_CHOICE = "unknown";
/** @hime5 oxlint-plugin-decision.test.answer.function-key */
const FUNCTION_KEY = "\u0000function";
/** @hime5 oxlint-plugin-decision.test.answer.serialized-function */
const SERIALIZED_FUNCTION = /\{"\\u0000function":(?<source>"(?:[^"\\]|\\.)*")\}/u;
/** @hime5 oxlint-plugin-decision.test.answer.split-step */
const SPLIT_STEP = 2;
/** @hime5 oxlint-plugin-decision.test.answer.text-part */
const TEXT_PART = 0;
/** @hime5 oxlint-plugin-decision.test.answer.typesafe-default */
const TYPESAFE_DEFAULT = "typesafe/jev-latest";

const callRule: DecisionRule = {
  id: "any-call",
  target: "call",
  question: "Does this call write personal data to a log?",
  cutoffOffset: -0.1,
};

/** @hime5 oxlint-plugin-decision.test.answer.question-schema */
const QuestionSchema = Schema.Struct({
  type: Schema.String,
  instructions: Schema.String,
  criteria: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});

/** @hime5 oxlint-plugin-decision.test.answer.text-record */
const TextRecord = Schema.Record(Schema.String, Schema.String);

/** @hime5 oxlint-plugin-decision.test.answer.body-schema */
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

/** @hime5 oxlint-plugin-decision.test.answer.logged-request */
interface LoggedRequest {
  readonly authorization: string;
  readonly body: Body;
}

/** @hime5 oxlint-plugin-decision.test.answer.mock-state */
interface MockState {
  readonly log: Ref.Ref<readonly LoggedRequest[]>;
  readonly hits: Ref.Ref<Readonly<Record<string, number>>>;
}

/** @hime5 oxlint-plugin-decision.test.answer.mock-shape */
interface MockShape extends MockState {
  readonly baseURL: string;
}

class MockTypesafe extends Context.Service<MockTypesafe, MockShape>()(
  "@r_masseater/oxlint-plugin-decision/answer.boundary.test/MockTypesafe",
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

const mockAnswer: {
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

/** @hime5 oxlint-plugin-decision.test.answer.unauthorized */
const unauthorized = HttpServerResponse.jsonUnsafe(
  { detail: { message: "bad key" } },
  { status: UNAUTHORIZED },
);

/** @hime5 oxlint-plugin-decision.test.answer.out-of-budget */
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
  return Effect.succeed(HttpServerResponse.jsonUnsafe(mockAnswer(body, token, hits)));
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

/** @hime5 oxlint-plugin-decision.test.answer.mock-live */
const MockLive = Layer.effect(
  MockTypesafe,
  Effect.gen(function* make() {
    const log = yield* Ref.make<readonly LoggedRequest[]>([]);
    const hits = yield* Ref.make<Readonly<Record<string, number>>>({});
    const baseURL = yield* HttpServer.addressFormattedWith((address) => Effect.succeed(address));
    return { log, hits, baseURL };
  }),
);

/** @hime5 oxlint-plugin-decision.test.answer.routes */
const routes = Layer.unwrap(
  Effect.gen(function* serve() {
    const state = yield* MockTypesafe;
    return HttpRouter.serve(HttpRouter.add("POST", "/v1/systemone", handler(state)), {
      disableLogger: true,
      disableListenLog: true,
    });
  }),
);

/** @hime5 oxlint-plugin-decision.test.answer.mock-typesafe-layer */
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

/** @hime5 oxlint-plugin-decision.test.answer.plugin-path */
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

/** @hime5 oxlint-plugin-decision.test.answer.project-run */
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

/** @hime5 oxlint-plugin-decision.test.answer.source */
const SOURCE = "ok();\nconsole.log(user.email, user.phone);\n";

const answered = (
  answer: NonNullable<DecisionRule["answer"]>,
  expected: readonly string[],
): Effect.Effect<void, TestError, Services | MockTypesafe> =>
  Effect.gen(function* test() {
    const env = yield* mockEnv("test-key");
    const run = yield* lintProject({
      files: { "log.js": SOURCE },
      options: { rules: [{ ...callRule, answer }] },
      env,
    });
    deepStrictEqual(decisionLines(run), expected);
  });

/** @hime5 oxlint-plugin-decision.test.answer.classify */
const classify = answered(
  {
    kind: "classify",
    labels: { safe: "Logs nothing personal", leaks: "Logs personal data" },
    report: ["leaks"],
  },
  [
    "log.js:2:1: [any-call] typesafe/mock-decider answered leaks (0.99 >= 0.80): Does this call write personal data to a log? [Error/decision(any-call)]",
  ],
);

/** @hime5 oxlint-plugin-decision.test.answer.severity */
const severity = answered({ kind: "severity" }, [
  "log.js:2:1: [any-call] typesafe/mock-decider answered error (0.99 >= 0.80): Does this call write personal data to a log? [Error/decision(any-call)]",
]);

/** @hime5 oxlint-plugin-decision.test.answer.severity-above-error */
const severityAboveError = answered({ kind: "severity", minimum: "error" }, [
  "log.js:2:1: [any-call] typesafe/mock-decider answered error (0.99 >= 0.80): Does this call write personal data to a log? [Error/decision(any-call)]",
]);

/** @hime5 oxlint-plugin-decision.test.answer.asks-choice */
const asksChoice = Effect.gen(function* test() {
  yield* severity;
  const requests = yield* loggedRequests;
  const question = Arr.head(requests).pipe(
    Option.flatMap(({ body }) => Option.fromUndefinedOr(body.questions["s0"])),
    Option.map(({ type, criteria }) => ({ type, criteria })),
  );
  deepStrictEqual(
    question,
    Option.some({
      type: "choice",
      criteria: {
        none: "No problem",
        info: "Worth noting, but not a problem",
        warn: "Likely a problem",
        error: "Clearly a problem",
      },
    }),
  );
});

layer(nodeServices, { excludeTestServices: true })("answer kinds", (it) => {
  it.effect(
    "reports a classify rule only for the labels it lists",
    () => withMock(classify),
    TIMEOUT,
  );

  it.effect(
    "reports a severity rule at or above warn by default",
    () => withMock(severity),
    TIMEOUT,
  );

  it.effect("honours a severity rule's minimum", () => withMock(severityAboveError), TIMEOUT);

  it.effect(
    "asks a severity rule as a choice between the four levels",
    () => withMock(asksChoice),
    TIMEOUT,
  );
});
