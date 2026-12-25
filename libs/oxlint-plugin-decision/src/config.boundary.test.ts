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

/** @hime5 oxlint-plugin-decision.test.config.passed-env */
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

/** @hime5 oxlint-plugin-decision.test.config.env */
type Env = Readonly<Record<string, string>>;

/** @hime5 oxlint-plugin-decision.test.config.oxlint-run */
interface OxlintRun {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** @hime5 oxlint-plugin-decision.test.config.oxlint-call */
interface OxlintCall {
  readonly cwd: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/** @hime5 oxlint-plugin-decision.test.config.services */
type Services = FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner;

/** @hime5 oxlint-plugin-decision.test.config.test-error */
type TestError =
  | PlatformError
  | Schema.SchemaError
  | Config.ConfigError
  | HttpServerError.ServeError;

/** @hime5 oxlint-plugin-decision.test.config.data-first-arity */
const DATA_FIRST_ARITY = 2;
/** @hime5 oxlint-plugin-decision.test.config.data-first-arity-3 */
const DATA_FIRST_ARITY_3 = 3;
/** @hime5 oxlint-plugin-decision.test.config.timeout */
const TIMEOUT = 120_000;
/** @hime5 oxlint-plugin-decision.test.config.passed */
const PASSED = 0;
/** @hime5 oxlint-plugin-decision.test.config.unauthorized-2 */
const UNAUTHORIZED = 401;
/** @hime5 oxlint-plugin-decision.test.config.too-many-requests */
const TOO_MANY_REQUESTS = 429;
/** @hime5 oxlint-plugin-decision.test.config.forbidden */
const FORBIDDEN = 403;
/** @hime5 oxlint-plugin-decision.test.config.pii-marker */
const PII_MARKER = "user.email, user.phone";
/** @hime5 oxlint-plugin-decision.test.config.marker-by-question */
const MARKER_BY_QUESTION: Readonly<Record<string, string>> = {
  "personal data": PII_MARKER,
  "reading or fetching data": "loaded",
  "language model": String.raw`refunds.\n\n`,
};
/** @hime5 oxlint-plugin-decision.test.config.yes */
const YES = 0.95;
/** @hime5 oxlint-plugin-decision.test.config.no */
const NO = 0.05;
/** @hime5 oxlint-plugin-decision.test.config.sure */
const SURE = 0.99;
/** @hime5 oxlint-plugin-decision.test.config.no-hits */
const NO_HITS = 0;
/** @hime5 oxlint-plugin-decision.test.config.first-hit */
const FIRST_HIT = 1;
/** @hime5 oxlint-plugin-decision.test.config.unknown-choice */
const UNKNOWN_CHOICE = "unknown";
/** @hime5 oxlint-plugin-decision.test.config.function-key */
const FUNCTION_KEY = "\u0000function";
/** @hime5 oxlint-plugin-decision.test.config.serialized-function */
const SERIALIZED_FUNCTION = /\{"\\u0000function":(?<source>"(?:[^"\\]|\\.)*")\}/u;
/** @hime5 oxlint-plugin-decision.test.config.split-step */
const SPLIT_STEP = 2;
/** @hime5 oxlint-plugin-decision.test.config.text-part */
const TEXT_PART = 0;
/** @hime5 oxlint-plugin-decision.test.config.typesafe-default */
const TYPESAFE_DEFAULT = "typesafe/jev-latest";

/** @hime5 oxlint-plugin-decision.test.config.question-schema */
const QuestionSchema = Schema.Struct({
  type: Schema.String,
  instructions: Schema.String,
  criteria: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});

/** @hime5 oxlint-plugin-decision.test.config.text-record */
const TextRecord = Schema.Record(Schema.String, Schema.String);

/** @hime5 oxlint-plugin-decision.test.config.body-schema */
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

/** @hime5 oxlint-plugin-decision.test.config.logged-request */
interface LoggedRequest {
  readonly authorization: string;
  readonly body: Body;
}

/** @hime5 oxlint-plugin-decision.test.config.mock-state */
interface MockState {
  readonly log: Ref.Ref<readonly LoggedRequest[]>;
  readonly hits: Ref.Ref<Readonly<Record<string, number>>>;
}

/** @hime5 oxlint-plugin-decision.test.config.mock-shape */
interface MockShape extends MockState {
  readonly baseURL: string;
}

class MockTypesafe extends Context.Service<MockTypesafe, MockShape>()(
  "@r_masseater/oxlint-plugin-decision/config.boundary.test/MockTypesafe",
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

/** @hime5 oxlint-plugin-decision.test.config.unauthorized */
const unauthorized = HttpServerResponse.jsonUnsafe(
  { detail: { message: "bad key" } },
  { status: UNAUTHORIZED },
);

/** @hime5 oxlint-plugin-decision.test.config.out-of-budget */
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

/** @hime5 oxlint-plugin-decision.test.config.mock-live */
const MockLive = Layer.effect(
  MockTypesafe,
  Effect.gen(function* make() {
    const log = yield* Ref.make<readonly LoggedRequest[]>([]);
    const hits = yield* Ref.make<Readonly<Record<string, number>>>({});
    const baseURL = yield* HttpServer.addressFormattedWith((address) => Effect.succeed(address));
    return { log, hits, baseURL };
  }),
);

/** @hime5 oxlint-plugin-decision.test.config.routes */
const routes = Layer.unwrap(
  Effect.gen(function* serve() {
    const state = yield* MockTypesafe;
    return HttpRouter.serve(HttpRouter.add("POST", "/v1/systemone", handler(state)), {
      disableLogger: true,
      disableListenLog: true,
    });
  }),
);

/** @hime5 oxlint-plugin-decision.test.config.mock-typesafe-layer */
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

/** @hime5 oxlint-plugin-decision.test.config.plugin-path */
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

/** @hime5 oxlint-plugin-decision.test.config.project-run */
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

/** @hime5 oxlint-plugin-decision.test.config.unknown-option */
const UNKNOWN_OPTION: object = { foo: 1 };

/** @hime5 oxlint-plugin-decision.test.config.repo-context */
const REPO_CONTEXT: object = { context: { scope: "repo" } };

/** @hime5 oxlint-plugin-decision.test.config.unknown-provider */
const UNKNOWN_PROVIDER: object = { model: "acme/model-1" };

/** @hime5 oxlint-plugin-decision.test.config.chat-model */
const CHAT_MODEL: object = { model: "cloudflare/@cf/qwen/qwen3.8-27b" };

/** @hime5 oxlint-plugin-decision.test.config.bare-model */
const BARE_MODEL: object = { model: "jev-latest" };

/** @hime5 oxlint-plugin-decision.test.config.decision-models-only */
const DECISION_MODELS_ONLY = "model must be a decision model";

const customPlugin = (
  dist: string,
): string => `import { createDecisionPlugin, defineDecisionRule } from ${toJson(dist)};

export default createDecisionPlugin({
  name: "custom",
  rules: [
    defineDecisionRule({ id: "code-rule", target: "call", question: "Does this call write personal data to a log?", cutoffOffset: -0.1 }),
    defineDecisionRule({ id: "off-rule", target: "file", question: "Is this a file?", cutoffOffset: -0.1 }),
  ],
});
`;

/** @hime5 oxlint-plugin-decision.test.config.custom-line */
const CUSTOM_LINE =
  "log.js:1:1: [code-rule] typesafe/mock-decider answered yes (0.95 >= 0.80): Does this call write personal data to a log? [Error/custom(code-rule)]";

/** @hime5 oxlint-plugin-decision.test.config.registers-rules */
const registersRules = Effect.scoped(
  Effect.gen(function* test() {
    const plugin = yield* pluginPath;
    const cwd = yield* writeProject({
      "plugin.mjs": customPlugin(plugin),
      "log.js": "console.log(user.email, user.phone);\n",
      "oxlint.config.ts": configSource({
        jsPlugins: ["./plugin.mjs"],
        settings: { custom: { model: "typesafe/jev-latest", ci: "fail" } },
        rules: { "custom/code-rule": "error" },
      }),
    });
    const args = ["--format", "unix", "-c", "oxlint.config.ts", "log.js"];
    const without = yield* runOxlint({ cwd, args, env: {} });
    strictEqual(without.status, PASSED, outputOf(without));
    assertInclude(without.stderr, "TYPESAFE_API_KEY is not set, skipping typesafe models");
    const withKey = yield* runOxlint({ cwd, args, env: yield* mockEnv("test-key") });
    deepStrictEqual(
      pipe(
        Str.split(withKey.stdout, "\n"),
        Arr.filter((line) => Str.includes("custom(")(line)),
      ),
      [CUSTOM_LINE],
    );
    const requests = yield* loggedRequests;
    deepStrictEqual(
      pipe(
        requests,
        Arr.flatMap(({ body }) => Rec.values(body.questions)),
        Arr.map(({ instructions }) => instructions),
      ),
      [
        'Consider only snippet "s0" in state.snippets. Does this call write personal data to a log?',
      ],
    );
  }),
);

/** @hime5 oxlint-plugin-decision.test.config.below-lowest */
const BELOW_LOWEST = -0.41;

/** @hime5 oxlint-plugin-decision.test.config.above-highest */
const ABOVE_HIGHEST = 0.11;

/** @hime5 oxlint-plugin-decision.test.config.good-rule */
const goodRule: DecisionRule = {
  id: "a",
  target: "call",
  question: "Is it bad?",
  cutoffOffset: -0.1,
};

const fileRuleAt = (cutoffOffset: number): DecisionRule => ({
  ...goodRule,
  target: "file",
  location: { question: "Where?", cutoffOffset },
});

/** @hime5 oxlint-plugin-decision.test.config.bad-configs */
const badConfigs: readonly (readonly [string, DecisionPluginSetup, string])[] = [
  [
    "location is configured for a non-file rule",
    { rules: [{ ...goodRule, location: { question: "Where?", cutoffOffset: -0.1 } }] },
    "location is supported only for file rules",
  ],
  ["a location cutoffOffset is below -0.4", { rules: [fileRuleAt(BELOW_LOWEST)] }, "cutoffOffset"],
  [
    "a rule cutoffOffset is below -0.4",
    { rules: [{ ...goodRule, cutoffOffset: BELOW_LOWEST }] },
    "cutoffOffset",
  ],
  ["a location cutoffOffset is above 0.1", { rules: [fileRuleAt(ABOVE_HIGHEST)] }, "cutoffOffset"],
  [
    "a rule sets the absolute cutoff the offset replaced",
    { rules: [{ ...goodRule, cutoff: 0.8 } as DecisionRule] },
    "cutoff",
  ],
  [
    "a plugin-level field is unknown",
    { rules: [goodRule], ...UNKNOWN_OPTION },
    "invalid createDecisionPlugin options: Expected no excess property",
  ],
  [
    "two rules share an id",
    { rules: [goodRule, { ...goodRule, target: "file", question: "Other?" }] },
    'oxlint-plugin-decision: rule id "a" is used more than once',
  ],
  [
    "a model names an unknown provider",
    { rules: [goodRule], ...UNKNOWN_PROVIDER },
    DECISION_MODELS_ONLY,
  ],
  ["a model is a chat model", { rules: [goodRule], ...CHAT_MODEL }, DECISION_MODELS_ONLY],
  [
    "a model has no provider prefix",
    { rules: [{ ...goodRule, ...BARE_MODEL }] },
    DECISION_MODELS_ONLY,
  ],
  [
    "a classify rule reports a label it does not list",
    {
      rules: [
        {
          ...goodRule,
          answer: { kind: "classify", labels: { ok: "Fine", bad: "Not fine" }, report: ["worse"] },
        },
      ],
    },
    "every label in report must be one of labels",
  ],
  ["a context scope is unknown", { rules: [{ ...goodRule, ...REPO_CONTEXT }] }, "context"],
];

const refuses = ([, options, expected]: readonly [
  string,
  DecisionPluginSetup,
  string,
]): Effect.Effect<void, TestError, Services> =>
  Effect.gen(function* test() {
    const run = yield* lintProject({
      files: { "pass.js": "ok();\n" },
      options,
      env: {},
      format: "default",
    });
    strictEqual(run.status === PASSED, false);
    assertInclude(outputOf(run), expected);
  });

layer(nodeServices, { excludeTestServices: true })("plugin configuration", (it) => {
  it.effect(
    "registers each rule under its own id and asks only for the enabled ones",
    () => withMock(registersRules),
    TIMEOUT,
  );

  it.effect.each(badConfigs)(
    "refuses a config where %s",
    (badConfig) => refuses(badConfig),
    TIMEOUT,
  );
});
