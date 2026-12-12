import { layerTest } from "@effect/platform-node/NodeHttpServer";
import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/node-repo/text";
import {
  Array as Arr,
  Boolean as Bool,
  Config,
  Context,
  Effect,
  FileSystem,
  Function as Fn,
  Layer,
  Number as Num,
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

import { PREFIX } from "#/decision/index.ts";
import type { CiBehavior, DecisionPluginSetup, DecisionRule } from "#/decision/index.ts";

/** @hime5 oxlint-plugin-decision.test.refinement.passed-env */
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

/** @hime5 oxlint-plugin-decision.test.refinement.decision-plugins */
const DECISION_PLUGINS: readonly string[] = ["decision", "team"];

/** @hime5 oxlint-plugin-decision.test.refinement.oxlint-run */
interface OxlintRun {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** @hime5 oxlint-plugin-decision.test.refinement.oxlint-call */
interface OxlintCall {
  readonly cwd: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/** @hime5 oxlint-plugin-decision.test.refinement.services */
type Services = FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner;

/** @hime5 oxlint-plugin-decision.test.refinement.test-error */
type TestError =
  | PlatformError
  | Schema.SchemaError
  | Config.ConfigError
  | HttpServerError.ServeError;

/** @hime5 oxlint-plugin-decision.test.refinement.data-first-arity */
const DATA_FIRST_ARITY = 2;
/** @hime5 oxlint-plugin-decision.test.refinement.data-first-arity-3 */
const DATA_FIRST_ARITY_3 = 3;
/** @hime5 oxlint-plugin-decision.test.refinement.timeout */
const TIMEOUT = 120_000;
/** @hime5 oxlint-plugin-decision.test.refinement.failed */
const FAILED = 1;
/** @hime5 oxlint-plugin-decision.test.refinement.unauthorized-2 */
const UNAUTHORIZED = 401;
/** @hime5 oxlint-plugin-decision.test.refinement.too-many-requests */
const TOO_MANY_REQUESTS = 429;
/** @hime5 oxlint-plugin-decision.test.refinement.forbidden */
const FORBIDDEN = 403;
/** @hime5 oxlint-plugin-decision.test.refinement.location-suffix */
const LOCATION_SUFFIX = "_location";
/** @hime5 oxlint-plugin-decision.test.refinement.pii-marker */
const PII_MARKER = "user.email, user.phone";
/** @hime5 oxlint-plugin-decision.test.refinement.marker-by-question */
const MARKER_BY_QUESTION: Readonly<Record<string, string>> = {
  "personal data": PII_MARKER,
  "reading or fetching data": "loaded",
  "language model": String.raw`refunds.\n\n`,
};
/** @hime5 oxlint-plugin-decision.test.refinement.yes */
const YES = 0.95;
/** @hime5 oxlint-plugin-decision.test.refinement.no */
const NO = 0.05;
/** @hime5 oxlint-plugin-decision.test.refinement.sure */
const SURE = 0.99;
/** @hime5 oxlint-plugin-decision.test.refinement.unsure */
const UNSURE = 0.6;
/** @hime5 oxlint-plugin-decision.test.refinement.no-hits */
const NO_HITS = 0;
/** @hime5 oxlint-plugin-decision.test.refinement.first-hit */
const FIRST_HIT = 1;
/** @hime5 oxlint-plugin-decision.test.refinement.second-hit */
const SECOND_HIT = 2;
/** @hime5 oxlint-plugin-decision.test.refinement.unknown-choice */
const UNKNOWN_CHOICE = "unknown";
/** @hime5 oxlint-plugin-decision.test.refinement.located-line */
const LOCATED_LINE = /^L(?<line>\d+)\|/u;
/** @hime5 oxlint-plugin-decision.test.refinement.range-key */
const RANGE_KEY = /^L(?<start>\d+)(?:-L(?<end>\d+))?$/u;
/** @hime5 oxlint-plugin-decision.test.refinement.function-key */
const FUNCTION_KEY = "\u0000function";
/** @hime5 oxlint-plugin-decision.test.refinement.serialized-function */
const SERIALIZED_FUNCTION = /\{"\\u0000function":(?<source>"(?:[^"\\]|\\.)*")\}/u;
/** @hime5 oxlint-plugin-decision.test.refinement.split-step */
const SPLIT_STEP = 2;
/** @hime5 oxlint-plugin-decision.test.refinement.text-part */
const TEXT_PART = 0;
/** @hime5 oxlint-plugin-decision.test.refinement.typesafe-default */
const TYPESAFE_DEFAULT = "typesafe/jev-latest";
/** @hime5 oxlint-plugin-decision.test.refinement.padding-lines */
const PADDING_LINES = 600;
/** @hime5 oxlint-plugin-decision.test.refinement.max-snippet-chars */
const MAX_SNIPPET_CHARS = 64_000;
/** @hime5 oxlint-plugin-decision.test.refinement.cache-dir */
const CACHE_DIR = `node_modules/.cache/${PREFIX}`;

/** @hime5 oxlint-plugin-decision.test.refinement.question-schema */
const QuestionSchema = Schema.Struct({
  type: Schema.String,
  instructions: Schema.String,
  criteria: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});

/** @hime5 oxlint-plugin-decision.test.refinement.text-record */
const TextRecord = Schema.Record(Schema.String, Schema.String);

/** @hime5 oxlint-plugin-decision.test.refinement.body-schema */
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

/** @hime5 oxlint-plugin-decision.test.refinement.logged-request */
interface LoggedRequest {
  readonly authorization: string;
  readonly body: Body;
}

/** @hime5 oxlint-plugin-decision.test.refinement.mock-state */
interface MockState {
  readonly log: Ref.Ref<readonly LoggedRequest[]>;
  readonly hits: Ref.Ref<Readonly<Record<string, number>>>;
}

/** @hime5 oxlint-plugin-decision.test.refinement.mock-shape */
interface MockShape extends MockState {
  readonly baseURL: string;
}

class MockTypesafe extends Context.Service<MockTypesafe, MockShape>()(
  "@r_masseater/oxlint-plugin-decision/refinement.test/MockTypesafe",
) {}

type MockTest<Value = void> = Effect.Effect<Value, TestError, Services | MockTypesafe>;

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

const isRefinement = (body: Body): boolean =>
  pipe(
    Rec.keys(body.questions),
    Arr.every((ref) => Str.endsWith(LOCATION_SUFFIX)(ref)),
  );

const markedLine = (snippet: string): number =>
  Arr.findFirst(Str.split(snippet, "\n"), (text) => Str.includes(PII_MARKER)(text)).pipe(
    Option.flatMap((text) => Option.fromNullishOr(LOCATED_LINE.exec(text))),
    Option.flatMap((found) => Option.fromUndefinedOr(found.groups)),
    Option.flatMap((groups) => lookup(groups, "line")),
    Option.match({ onNone: () => Number.NaN, onSome: Number }),
  );

const keyContains = (key: string, line: number): boolean =>
  Option.fromNullishOr(RANGE_KEY.exec(key)).pipe(
    Option.flatMap((found) => Option.fromUndefinedOr(found.groups)),
    Option.exists((groups) => {
      const start = Number(groups["start"]);
      const end = Number(Option.getOrElse(lookup(groups, "end"), () => groups["start"]));
      return Num.between(line, { minimum: start, maximum: end });
    }),
  );

const selectedChoice = (body: Body, ref: string, token: string): string => {
  if (token === "location-unknown") {
    return UNKNOWN_CHOICE;
  }
  const line = markedLine(snippetOf(body, Str.replace(LOCATION_SUFFIX, "")(ref)));
  return lookup(body.questions, ref).pipe(
    Option.flatMap((question) => Option.fromUndefinedOr(question.criteria)),
    Option.flatMap((criteria) =>
      Arr.findFirst(Rec.keys(criteria), (key) => keyContains(key, line)),
    ),
    Option.getOrElse(() => UNKNOWN_CHOICE),
  );
};

const choiceAnswer = (body: Body, ref: string, token: string): unknown => {
  const choice = selectedChoice(body, ref, token);
  let probability = SURE;
  if (token === "location-uncertain") {
    probability = UNSURE;
  }
  return { type: "choice", choice, probabilities: { [choice]: probability } };
};

const noulScore = (body: Body, ref: string, token: string): number => {
  if (token === "location-always-positive") {
    return SURE;
  }
  if (token === "location-no-violation") {
    return NO;
  }
  const instructions = lookup(body.questions, ref).pipe(
    Option.match({ onNone: () => "", onSome: (question) => question.instructions }),
  );
  return scoreFor(instructions, snippetOf(body, ref));
};

const skipsChoice = (body: Body, token: string, hits: number): boolean =>
  (token === "location-missing-once" && hits === FIRST_HIT) ||
  (token === "refinement-missing-once" && isRefinement(body) && hits === SECOND_HIT);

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
  (body: Body, token: string, hits: number) =>
  ([ref, question]: readonly [string, Body["questions"][string]]): readonly [string, unknown][] => {
    if (question.type !== "choice") {
      return [[ref, { type: "noul", noul: noulScore(body, ref, token) }]];
    }
    if (!Str.endsWith(LOCATION_SUFFIX)(ref)) {
      return [[ref, labelAnswer(body, ref, question)]];
    }
    if (skipsChoice(body, token, hits)) {
      return [];
    }
    return [[ref, choiceAnswer(body, ref, token)]];
  };

const mockAnswer: {
  (token: string, hits: number): (body: Body) => unknown;
  (body: Body, token: string, hits: number): unknown;
} = Fn.dual(DATA_FIRST_ARITY_3, (body: Body, token: string, hits: number): unknown => {
  const answers = Rec.fromEntries(
    pipe(
      Rec.toEntries(body.questions),
      Arr.flatMap((entry) => answerOf(body, token, hits)(entry)),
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

/** @hime5 oxlint-plugin-decision.test.refinement.unauthorized */
const unauthorized = HttpServerResponse.jsonUnsafe(
  { detail: { message: "bad key" } },
  { status: UNAUTHORIZED },
);

/** @hime5 oxlint-plugin-decision.test.refinement.out-of-budget */
const outOfBudget = HttpServerResponse.jsonUnsafe(
  { detail: { message: "Workspace weekly budget of $5.00 exceeded." } },
  { status: FORBIDDEN },
);

const replyFor = (
  body: Body,
  token: string,
  hits: number,
): Effect.Effect<HttpServerResponse.HttpServerResponse> => {
  const refinement = isRefinement(body);
  if (token === "slow" || (refinement && token === "refinement-slow")) {
    return Effect.never;
  }
  if (token === "unauthorized" || (refinement && token === "refinement-fails")) {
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

/** @hime5 oxlint-plugin-decision.test.refinement.mock-live */
const MockLive = Layer.effect(
  MockTypesafe,
  Effect.gen(function* make() {
    const log = yield* Ref.make<readonly LoggedRequest[]>([]);
    const hits = yield* Ref.make<Readonly<Record<string, number>>>({});
    const baseURL = yield* HttpServer.addressFormattedWith((address) => Effect.succeed(address));
    return { log, hits, baseURL };
  }),
);

/** @hime5 oxlint-plugin-decision.test.refinement.routes */
const routes = Layer.unwrap(
  Effect.gen(function* serve() {
    const state = yield* MockTypesafe;
    return HttpRouter.serve(HttpRouter.add("POST", "/v1/systemone", handler(state)), {
      disableLogger: true,
      disableListenLog: true,
    });
  }),
);

/** @hime5 oxlint-plugin-decision.test.refinement.mock-typesafe-layer */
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

/** @hime5 oxlint-plugin-decision.test.refinement.plugin-path */
const pluginPath = inPackage("dist", "index.mjs");

const cacheDirOf = (root: string): Effect.Effect<string, never, Path.Path> =>
  Path.Path.pipe(Effect.map((path) => path.join(root, CACHE_DIR)));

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

/** @hime5 oxlint-plugin-decision.test.refinement.span */
const Span = Schema.Struct({
  offset: Schema.Finite,
  line: Schema.Finite,
  column: Schema.Finite,
  length: Schema.Finite,
});

/** @hime5 oxlint-plugin-decision.test.refinement.diagnostic */
const Diagnostic = Schema.Struct({
  code: Schema.String,
  message: Schema.String,
  labels: Schema.Array(Schema.Struct({ span: Span })),
});

/** @hime5 oxlint-plugin-decision.test.refinement.report */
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

const withMock = <Value>(
  effect: Effect.Effect<Value, TestError, MockTypesafe | Services>,
): Effect.Effect<Value, TestError, Services> =>
  MockTypesafeLayer.pipe(
    Layer.build,
    Effect.flatMap((context) => Effect.provideContext(effect, context)),
    Effect.scoped,
  );

const outputOf = (run: OxlintRun): string => `${run.stdout}${run.stderr}`;

/** @hime5 oxlint-plugin-decision.test.refinement.source */
const SOURCE =
  "// Context 🐱\nexport function logUser(user) {\n\n\tconsole.log(user.email, user.phone);  \n}\n";

/** @hime5 oxlint-plugin-decision.test.refinement.large-source */
const LARGE_SOURCE = `${Str.repeat(PADDING_LINES)("// Context\n")}${SOURCE}`;

const fileRule: DecisionRule = {
  id: "no-personal-data",
  target: "file",
  question: "Does this file log personal data?",
  cutoff: 0.9,
  location: { question: "Select the call that logs personal data.", cutoff: 0.8 },
};

/** @hime5 oxlint-plugin-decision.test.refinement.linted */
interface Linted {
  readonly run: OxlintRun;
  readonly diagnostics: readonly OxlintDiagnostic[];
}

/** @hime5 oxlint-plugin-decision.test.refinement.location-project */
interface LocationProject {
  readonly cwd: string;
  readonly lint: Effect.Effect<Linted, TestError, Services>;
}

/** @hime5 oxlint-plugin-decision.test.refinement.project-setup */
interface ProjectSetup {
  readonly text?: string;
  readonly options?: Partial<DecisionPluginSetup>;
  readonly token?: string;
}

/** @hime5 oxlint-plugin-decision.test.refinement.args */
const ARGS = [
  "--threads=1",
  "--disable-nested-config",
  "--format=json",
  "-c",
  "oxlint.config.ts",
  "source.ts",
];

const locationProject = ({
  text = SOURCE,
  options = {},
  token = "test-key",
}: ProjectSetup): Effect.Effect<
  LocationProject,
  PlatformError,
  Services | MockTypesafe | Scope.Scope
> =>
  Effect.gen(function* setup() {
    const project = yield* projectFilesFor(
      {
        ci: "fail",
        maxSnippetChars: MAX_SNIPPET_CHARS,
        rules: [fileRule],
        ...options,
      },
      {},
    );
    const cwd = yield* writeProject({ "source.ts": text, ...project });
    const env = { ...(yield* mockEnv(token)), CI: "1" };
    const lint = Effect.gen(function* lintOnce() {
      const run = yield* runOxlint({ cwd, args: ARGS, env });
      return { run, diagnostics: yield* diagnosticsOf(run) };
    });
    return { cwd, lint };
  });

const lineOf = (diagnostics: readonly OxlintDiagnostic[]): Option.Option<number> =>
  Arr.head(diagnostics).pipe(Option.map((diagnostic) => firstSpan(diagnostic).line));

const cacheEntries = (
  cwd: string,
): Effect.Effect<readonly string[], TestError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* entries() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const dir = yield* cacheDirOf(cwd);
    const names = yield* fs.readDirectory(dir);
    return pipe(
      names,
      Arr.map((name) => path.join(dir, name)),
    );
  });

/** @hime5 oxlint-plugin-decision.test.refinement.first-line */
const FIRST_LINE = 1;

/** @hime5 oxlint-plugin-decision.test.refinement.call-line */
const CALL_LINE = 4;

/** @hime5 oxlint-plugin-decision.test.refinement.refined-line */
const REFINED_LINE = 604;

/** @hime5 oxlint-plugin-decision.test.refinement.none */
const NONE = 0;

/** @hime5 oxlint-plugin-decision.test.refinement.one */
const ONE = 1;

/** @hime5 oxlint-plugin-decision.test.refinement.two */
const TWO = 2;

/** @hime5 oxlint-plugin-decision.test.refinement.three */
const THREE = 3;

/** @hime5 oxlint-plugin-decision.test.refinement.four */
const FOUR = 4;

/** @hime5 oxlint-plugin-decision.test.refinement.short-timeout-ms */
const SHORT_TIMEOUT_MS = 5000;

/** @hime5 oxlint-plugin-decision.test.refinement.long-timeout-ms */
const LONG_TIMEOUT_MS = 60_000;

/** @hime5 oxlint-plugin-decision.test.refinement.failed-refinement */
interface FailedRefinement {
  readonly ci: CiBehavior;
  readonly token: string;
  readonly reason: string;
  readonly reported: number;
  readonly timeoutMs: number;
}

/** @hime5 oxlint-plugin-decision.test.refinement.missing-once-type */
interface MissingOnce {
  readonly token: string;
  readonly text: string;
  readonly line: number;
  readonly requests: number;
}

/** @hime5 oxlint-plugin-decision.test.refinement.refines */
const refines = Effect.scoped(
  Effect.gen(function* test() {
    const project = yield* locationProject({ text: LARGE_SOURCE });
    const first = yield* project.lint;
    strictEqual(first.run.status, FAILED);
    deepStrictEqual(lineOf(first.diagnostics), Option.some(REFINED_LINE));
    const requests = yield* loggedRequests;
    const states = pipe(
      requests,
      Arr.map(({ body }) => toJson(body.state)),
    );
    strictEqual(new Set(states).size, ONE);
    deepStrictEqual((yield* project.lint).diagnostics, first.diagnostics);
    strictEqual((yield* loggedRequests).length, TWO);
  }),
);

/** @hime5 oxlint-plugin-decision.test.refinement.keeps-later-findings */
const keepsLaterFindings = Effect.scoped(
  Effect.gen(function* test() {
    const project = yield* locationProject({
      text: LARGE_SOURCE,
      options: { rules: [fileRule, { ...fileRule, id: "another-file-rule" }] },
      token: "refinement-fails",
    });
    const { run, diagnostics } = yield* project.lint;
    strictEqual(run.status, FAILED);
    deepStrictEqual(
      pipe(
        diagnostics,
        Arr.map((diagnostic) => [
          Str.replace(
            /: http 401: .* while/u,
            ": http 401 while",
          )(pipe(Str.split(diagnostic.message, "]"), Arr.take(ONE), Arr.join(""))),
          firstSpan(diagnostic).line,
        ]),
      ),
      [
        ["[no-personal-data", FIRST_LINE],
        ["[another-file-rule", FIRST_LINE],
        [
          "oxlint-plugin-decision: http 401 while refining the location of [no-personal-data",
          FIRST_LINE,
        ],
      ],
    );
    strictEqual((yield* loggedRequests).length, TWO);
  }),
);

/** @hime5 oxlint-plugin-decision.test.refinement.failed-refinements */
const failedRefinements: readonly FailedRefinement[] = [
  {
    ci: "fail",
    token: "refinement-fails",
    reason: "401",
    reported: TWO,
    timeoutMs: LONG_TIMEOUT_MS,
  },
  {
    ci: "fail",
    token: "refinement-slow",
    reason: "timeout",
    reported: TWO,
    timeoutMs: SHORT_TIMEOUT_MS,
  },
  {
    ci: "skip",
    token: "refinement-fails",
    reason: "401",
    reported: ONE,
    timeoutMs: LONG_TIMEOUT_MS,
  },
  {
    ci: "skip",
    token: "refinement-slow",
    reason: "timeout",
    reported: ONE,
    timeoutMs: SHORT_TIMEOUT_MS,
  },
];

const preservesFinding = ({ ci, token, reason, reported, timeoutMs }: FailedRefinement): MockTest =>
  Effect.scoped(
    Effect.gen(function* test() {
      const project = yield* locationProject({
        text: LARGE_SOURCE,
        options: { ci, timeoutMs },
        token,
      });
      const { run, diagnostics } = yield* project.lint;
      strictEqual(run.status, FAILED, outputOf(run));
      deepStrictEqual(lineOf(diagnostics), Option.some(FIRST_LINE));
      assertInclude(outputOf(run), reason);
      strictEqual(diagnostics.length, reported);
      strictEqual((yield* loggedRequests).length, TWO);
    }),
  );

/** @hime5 oxlint-plugin-decision.test.refinement.missing-once */
const missingOnce: readonly MissingOnce[] = [
  { token: "location-missing-once", text: SOURCE, line: CALL_LINE, requests: TWO },
  { token: "refinement-missing-once", text: LARGE_SOURCE, line: REFINED_LINE, requests: THREE },
];

const retriesMalformed = ({ token, text, line, requests }: MissingOnce): MockTest =>
  Effect.scoped(
    Effect.gen(function* test() {
      const project = yield* locationProject({ text, token });
      deepStrictEqual(lineOf((yield* project.lint).diagnostics), Option.some(FIRST_LINE));
      deepStrictEqual(lineOf((yield* project.lint).diagnostics), Option.some(line));
      strictEqual((yield* loggedRequests).length, requests);
    }),
  );

/** @hime5 oxlint-plugin-decision.test.refinement.cached-answer-schema */
const CachedAnswer = Schema.fromJsonString(
  Schema.Struct({ model: Schema.String, answer: Schema.Struct({ type: Schema.String }) }),
);

const corruptChoice = (file: string): Effect.Effect<number, TestError, FileSystem.FileSystem> =>
  Effect.gen(function* corrupt() {
    const fs = yield* FileSystem.FileSystem;
    const raw = yield* fs.readFileString(file);
    const entry = yield* Schema.decodeEffect(CachedAnswer)(raw);
    if (entry.answer.type !== "choice") {
      return NONE;
    }
    const answer = { type: "choice", choice: "L999999" };
    const text = yield* Schema.encodeEffect(CachedAnswer)({ ...entry, answer });
    yield* fs.writeFileString(file, text);
    return ONE;
  });

/** @hime5 oxlint-plugin-decision.test.refinement.retries-corrupt-cache */
const retriesCorruptCache = Effect.scoped(
  Effect.gen(function* test() {
    const project = yield* locationProject({ text: LARGE_SOURCE });
    deepStrictEqual(lineOf((yield* project.lint).diagnostics), Option.some(REFINED_LINE));
    const entries = yield* cacheEntries(project.cwd);
    const corrupted = yield* Effect.all(
      pipe(
        entries,
        Arr.map((file) => corruptChoice(file)),
      ),
      { concurrency: 1 },
    );
    deepStrictEqual(Arr.sort(corrupted, Order.Number), [NONE, ONE, ONE]);
    deepStrictEqual(lineOf((yield* project.lint).diagnostics), Option.some(REFINED_LINE));
    strictEqual((yield* loggedRequests).length, FOUR);
  }),
);

layer(nodeServices, { excludeTestServices: true })("refining a large file's location", (it) => {
  it.effect(
    "narrows a range with full context and caches both requests",
    () => withMock(refines),
    TIMEOUT,
  );

  it.effect(
    "keeps later findings when a refinement fails, without more requests",
    () => withMock(keepsLaterFindings),
    TIMEOUT,
  );

  it.effect.each(failedRefinements)(
    "keeps the finding when refinement fails (%o)",
    (failure) => withMock(preservesFinding(failure)),
    TIMEOUT,
  );

  it.effect.each(missingOnce)(
    "retries a malformed location answer on the next run (%o)",
    (missing) => withMock(retriesMalformed(missing)),
    TIMEOUT,
  );

  it.effect(
    "retries malformed refinement answers already on disk",
    () => withMock(retriesCorruptCache),
    TIMEOUT,
  );
});
