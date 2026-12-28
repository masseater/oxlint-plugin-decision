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
  Number as Num,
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

/** @hime5 oxlint-plugin-decision.test.cloudflare.passed-env */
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

/** @hime5 oxlint-plugin-decision.test.cloudflare.decision-plugins */
const DECISION_PLUGINS: readonly string[] = ["decision", "team"];

/** @hime5 oxlint-plugin-decision.test.cloudflare.env */
type Env = Readonly<Record<string, string>>;

/** @hime5 oxlint-plugin-decision.test.cloudflare.oxlint-run */
interface OxlintRun {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** @hime5 oxlint-plugin-decision.test.cloudflare.oxlint-call */
interface OxlintCall {
  readonly cwd: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/** @hime5 oxlint-plugin-decision.test.cloudflare.services */
type Services = FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner;

/** @hime5 oxlint-plugin-decision.test.cloudflare.test-error */
type TestError =
  | PlatformError
  | Schema.SchemaError
  | Config.ConfigError
  | HttpServerError.ServeError;

/** @hime5 oxlint-plugin-decision.test.cloudflare.data-first-arity */
const DATA_FIRST_ARITY = 2;
/** @hime5 oxlint-plugin-decision.test.cloudflare.timeout */
const TIMEOUT = 120_000;
/** @hime5 oxlint-plugin-decision.test.cloudflare.passed */
const PASSED = 0;
/** @hime5 oxlint-plugin-decision.test.cloudflare.failed */
const FAILED = 1;
/** @hime5 oxlint-plugin-decision.test.cloudflare.unauthorized */
const UNAUTHORIZED = 401;
/** @hime5 oxlint-plugin-decision.test.cloudflare.too-many-requests */
const TOO_MANY_REQUESTS = 429;
/** @hime5 oxlint-plugin-decision.test.cloudflare.no-hits */
const NO_HITS = 0;
/** @hime5 oxlint-plugin-decision.test.cloudflare.first-hit */
const FIRST_HIT = 1;
/** @hime5 oxlint-plugin-decision.test.cloudflare.likely */
const LIKELY = 0.95;
/** @hime5 oxlint-plugin-decision.test.cloudflare.unlikely */
const UNLIKELY = 0.05;
/** @hime5 oxlint-plugin-decision.test.cloudflare.function-key */
const FUNCTION_KEY = "\u0000function";
/** @hime5 oxlint-plugin-decision.test.cloudflare.serialized-function */
const SERIALIZED_FUNCTION = /\{"\\u0000function":(?<source>"(?:[^"\\]|\\.)*")\}/u;
/** @hime5 oxlint-plugin-decision.test.cloudflare.split-step */
const SPLIT_STEP = 2;
/** @hime5 oxlint-plugin-decision.test.cloudflare.text-part */
const TEXT_PART = 0;
/** @hime5 oxlint-plugin-decision.test.cloudflare.typesafe-default */
const TYPESAFE_DEFAULT = "typesafe/jev-latest";

const callRule: DecisionRule = {
  id: "any-call",
  target: "call",
  question: "Does this call write personal data to a log?",
  cutoffOffset: -0.1,
};

/** @hime5 oxlint-plugin-decision.test.cloudflare.criteria */
const Criteria = Schema.Record(Schema.String, Schema.NullOr(Schema.String));

/** @hime5 oxlint-plugin-decision.test.cloudflare.question */
const Question = Schema.Struct({
  type: Schema.String,
  instructions: Schema.String,
  criteria: Schema.optional(Criteria),
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.run-body */
const RunBody = Schema.Struct({
  model: Schema.String,
  state: Schema.Unknown,
  questions: Schema.Record(Schema.String, Question),
});

type Body = typeof RunBody.Type;

/** @hime5 oxlint-plugin-decision.test.cloudflare.logged-run */
interface LoggedRun {
  readonly url: string;
  readonly authorization: string;
  readonly gateway: string;
  readonly collectLog: string;
  readonly metadata: string;
  readonly body: Body;
}

/** @hime5 oxlint-plugin-decision.test.cloudflare.mock-shape */
interface MockShape {
  readonly log: Ref.Ref<readonly LoggedRun[]>;
  readonly hits: Ref.Ref<number>;
  readonly baseURL: string;
}

class MockCloudflare extends Context.Service<MockCloudflare, MockShape>()(
  "@r_masseater/oxlint-plugin-decision/cloudflare.boundary.test/MockCloudflare",
) {}

const yesOf = (isYes: boolean): number =>
  Bool.match(isYes, { onTrue: () => LIKELY, onFalse: () => UNLIKELY });

const answerOf = (isYes: boolean, question: Body["questions"][string]): object => {
  if (question.type !== "choice") {
    return { type: "noul", noul: yesOf(isYes) };
  }
  const labels = Rec.keys(question.criteria ?? {});
  const choice = Option.getOrElse(Arr.last(labels), () => "");
  return {
    type: "choice",
    choice,
    confidence: LIKELY,
    probabilities: Rec.fromEntries(
      pipe(
        labels,
        Arr.map(
          (label) =>
            [
              label,
              Bool.match(label === choice, { onTrue: () => LIKELY, onFalse: () => UNLIKELY }),
            ] as const,
        ),
      ),
    ),
  };
};

const resultOf = (body: Body, isYes: boolean): object => ({
  success: true,
  errors: [],
  result: {
    model: body.model,
    answers: pipe(
      body.questions,
      Rec.map((question) => answerOf(isYes, question)),
    ),
    usage: { input_tokens: 1, output_tokens: 0 },
  },
});

const replyOf = (token: string): boolean => !Str.startsWith("no")(token);

const replyFor = (
  body: Body,
  token: string,
  hits: number,
): HttpServerResponse.HttpServerResponse => {
  if (token === "denied") {
    return HttpServerResponse.jsonUnsafe(
      { success: false, errors: [{ message: "Authentication error" }] },
      { status: UNAUTHORIZED },
    );
  }
  if (token === "spent") {
    return HttpServerResponse.jsonUnsafe(
      {
        success: false,
        result: {},
        messages: [],
        errors: [
          {
            message:
              "Spend limit exceeded: rule 'rule-id' (cost limit 0.11 per 86400s, sliding) for internal-workers-ai @cf/cloudflare/clef-flash",
            code: 2045,
          },
        ],
      },
      { status: TOO_MANY_REQUESTS },
    );
  }
  if (token === "busy" && hits === FIRST_HIT) {
    return HttpServerResponse.jsonUnsafe(
      {},
      { status: TOO_MANY_REQUESTS, headers: { "retry-after-ms": "10" } },
    );
  }
  return HttpServerResponse.jsonUnsafe(resultOf(body, replyOf(token)));
};

const loggedRunOf = (request: HttpServerRequest.HttpServerRequest, body: Body): LoggedRun => {
  const header = (name: string): string =>
    Option.getOrElse(Option.fromUndefinedOr(request.headers[name]), () => "");
  return {
    url: request.url,
    authorization: header("authorization"),
    gateway: header("cf-aig-gateway-id"),
    collectLog: header("cf-aig-collect-log"),
    metadata: header("cf-aig-metadata"),
    body,
  };
};

const handler = (
  state: MockShape,
): Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  HttpServerError.HttpServerError | Schema.SchemaError,
  HttpServerRequest.HttpServerRequest
> =>
  Effect.gen(function* handle() {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const json = yield* request.json;
    const body = yield* Schema.decodeUnknownEffect(RunBody)(json);
    const run = loggedRunOf(request, body);
    yield* Ref.update(state.log, (log) => [...log, run]);
    const hits = yield* Ref.updateAndGet(state.hits, (count) => Num.sum(count, FIRST_HIT));
    return replyFor(body, Str.replace("Bearer ", "")(run.authorization), hits);
  });

/** @hime5 oxlint-plugin-decision.test.cloudflare.mock-live */
const MockLive = Layer.effect(
  MockCloudflare,
  Effect.gen(function* make() {
    const log = yield* Ref.make<readonly LoggedRun[]>([]);
    const hits = yield* Ref.make(NO_HITS);
    const baseURL = yield* HttpServer.addressFormattedWith((address) =>
      Effect.succeed(`${address}/client/v4`),
    );
    return { log, hits, baseURL };
  }),
);

/** @hime5 oxlint-plugin-decision.test.cloudflare.routes */
const routes = Layer.unwrap(
  Effect.gen(function* serve() {
    const state = yield* MockCloudflare;
    return HttpRouter.serve(
      HttpRouter.add("POST", "/client/v4/accounts/:account/ai/run/*", handler(state)),
      { disableLogger: true, disableListenLog: true },
    );
  }),
);

/** @hime5 oxlint-plugin-decision.test.cloudflare.mock-cloudflare-layer */
const MockCloudflareLayer = routes.pipe(
  Layer.provideMerge(MockLive),
  Layer.provideMerge(layerTest),
);

const loggedRuns: Effect.Effect<readonly LoggedRun[], TestError, MockCloudflare> = Effect.gen(
  function* logged() {
    const { log } = yield* MockCloudflare;
    return yield* Ref.get(log);
  },
);

const cloudflareEnv = (
  token: string,
): Effect.Effect<Readonly<Record<string, string>>, never, MockCloudflare> =>
  MockCloudflare.pipe(
    Effect.map(({ baseURL }) => ({
      CLOUDFLARE_API_TOKEN: token,
      CLOUDFLARE_ACCOUNT_ID: "account-id",
      CLOUDFLARE_API_BASE_URL: baseURL,
    })),
  );

const inPackage = (...segments: readonly string[]): Effect.Effect<string, never, Path.Path> =>
  Effect.gen(function* resolve() {
    const path = yield* Path.Path;
    return path.join(import.meta.dirname, "..", ...segments);
  });

/** @hime5 oxlint-plugin-decision.test.cloudflare.plugin-path */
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

/** @hime5 oxlint-plugin-decision.test.cloudflare.project-run */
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

const outputOf = (run: OxlintRun): string => `${run.stdout}${run.stderr}`;

type CloudflareTest<Value = void> = Effect.Effect<Value, TestError, Services | MockCloudflare>;

/** @hime5 oxlint-plugin-decision.test.cloudflare.model */
const MODEL = "@cf/cloudflare/clef-flash";

/** @hime5 oxlint-plugin-decision.test.cloudflare.source */
const SOURCE = "console.log(user.email, user.phone);\n";

/** @hime5 oxlint-plugin-decision.test.cloudflare.yes-line */
const YES_LINE = `log.js:1:1: [any-call] cloudflare/${MODEL} answered yes (0.95 >= 0.80): Does this call write personal data to a log? [Error/decision(any-call)]`;

/** @hime5 oxlint-plugin-decision.test.cloudflare.retried */
const RETRIED = 2;

/** @hime5 oxlint-plugin-decision.test.cloudflare.two-calls */
const TWO_CALLS = "console.log(user.email);\nconsole.log(user.phone);\n";

/** @hime5 oxlint-plugin-decision.test.cloudflare.both */
const BOTH = 2;

const withCloudflare = <Value>(
  effect: Effect.Effect<Value, TestError, MockCloudflare | Services>,
): Effect.Effect<Value, TestError, Services> =>
  MockCloudflareLayer.pipe(
    Layer.build,
    Effect.flatMap((context) => Effect.provideContext(effect, context)),
    Effect.scoped,
  );

const lintWith = (
  token: string,
  extraEnv: Readonly<Record<string, string>> = {},
): CloudflareTest<OxlintRun> =>
  Effect.gen(function* lint() {
    const env = yield* cloudflareEnv(token);
    return yield* lintProject({
      files: { "log.js": SOURCE },
      options: { model: `cloudflare/${MODEL}`, rules: [callRule] },
      env: { ...env, ...extraEnv },
    });
  });

/** @hime5 oxlint-plugin-decision.test.cloudflare.reports-yes */
const reportsYes = Effect.gen(function* test() {
  const run = yield* lintWith("yes");
  strictEqual(run.status, FAILED, outputOf(run));
  deepStrictEqual(decisionLines(run), [YES_LINE]);
});

const summaryOf = ({ url, authorization, gateway, collectLog, body }: LoggedRun): object => ({
  url,
  authorization,
  gateway,
  collectLog,
  model: body.model,
  types: pipe(
    Rec.values(body.questions),
    Arr.map(({ type }) => type),
  ),
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.sends-gateway-request */
const sendsTheGatewayRequest = Effect.gen(function* test() {
  yield* lintWith("yes");
  const runs = yield* loggedRuns;
  deepStrictEqual(
    pipe(Arr.head(runs), Option.map(summaryOf)),
    Option.some({
      url: `/client/v4/accounts/account-id/ai/run/${MODEL}`,
      authorization: "Bearer yes",
      gateway: "default",
      collectLog: "false",
      model: "clef-flash",
      types: ["noul"],
    }),
  );
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.enables-log-collection */
const enablesLogCollection = Effect.gen(function* test() {
  yield* lintWith("yes", { CLOUDFLARE_AI_GATEWAY_COLLECT_LOG: "true" });
  const runs = yield* loggedRuns;
  deepStrictEqual(
    pipe(
      runs,
      Arr.map(({ collectLog }) => collectLog),
    ),
    ["true"],
  );
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.names-caller */
const namesTheCaller = Effect.gen(function* test() {
  yield* lintWith("yes", {
    GITHUB_ACTIONS: "true",
    GITHUB_REPOSITORY: "acme/app",
    CLOUDFLARE_AI_GATEWAY_ID: "team-gateway",
  });
  const runs = yield* loggedRuns;
  deepStrictEqual(
    pipe(
      runs,
      Arr.map(({ gateway, metadata }) => ({ gateway, metadata })),
    ),
    [
      {
        gateway: "team-gateway",
        metadata: toJson({
          tool: "oxlint-plugin-decision",
          repo: "acme/app",
          context: "github-actions",
        }),
      },
    ],
  );
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.passes-on-no */
const passesOnNo = Effect.gen(function* test() {
  const run = yield* lintWith("no");
  strictEqual(run.status, PASSED, outputOf(run));
  deepStrictEqual(decisionLines(run), []);
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.warns-on-denied */
const warnsOnDenied = Effect.gen(function* test() {
  const run = yield* lintWith("denied");
  strictEqual(run.status, PASSED, outputOf(run));
  assertInclude(run.stderr, "http 401: Authentication error");
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.retries-rate-limits */
const retriesRateLimits = Effect.gen(function* test() {
  const run = yield* lintWith("busy");
  strictEqual(run.status, FAILED, outputOf(run));
  deepStrictEqual(decisionLines(run), [YES_LINE]);
  const runs = yield* loggedRuns;
  strictEqual(runs.length, RETRIED);
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.one-request */
const ONE_REQUEST = 1;

/** @hime5 oxlint-plugin-decision.test.cloudflare.stops-at-spend-limit */
const stopsAskingOnceTheSpendLimitIsHit = Effect.gen(function* test() {
  const env = yield* cloudflareEnv("spent");
  const run = yield* lintProject({
    files: { "log.js": SOURCE, "other.js": SOURCE },
    options: { ci: "fail", model: `cloudflare/${MODEL}`, rules: [callRule] },
    env: { ...env, CI: "true" },
  });
  strictEqual(run.status, PASSED, outputOf(run));
  deepStrictEqual(decisionLines(run), []);
  assertInclude(run.stderr, "http 429: Spend limit exceeded");
  strictEqual((yield* loggedRuns).length, ONE_REQUEST);
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.asks-each-match */
const asksEachMatchWithItsSnippet = Effect.gen(function* test() {
  const env = yield* cloudflareEnv("yes");
  const run = yield* lintProject({
    files: { "log.js": TWO_CALLS },
    options: { model: `cloudflare/${MODEL}`, rules: [callRule] },
    env,
  });
  strictEqual(decisionLines(run).length, BOTH, outputOf(run));
  strictEqual((yield* loggedRuns).length, BOTH);
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.other-rule */
const otherRule = {
  ...callRule,
  id: "phone-call",
  question: "Does this call write a phone number to a log?",
};

const questionsOf = (runs: readonly LoggedRun[]): readonly string[] =>
  pipe(
    runs,
    Arr.flatMap(({ body }) => Rec.values(body.questions)),
    Arr.map(({ instructions }) => instructions),
  );

/** @hime5 oxlint-plugin-decision.test.cloudflare.cloudflare-model */
const CLOUDFLARE_MODEL = `cloudflare/${MODEL}`;

const rewriteConfig = (
  cwd: string,
  rules: readonly DecisionRule[],
): Effect.Effect<void, TestError, Services> =>
  Effect.gen(function* rewrite() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const files = yield* projectFilesFor({ model: CLOUDFLARE_MODEL, rules }, {});
    const write = ([name, content]: readonly [string, string]): Effect.Effect<void, TestError> =>
      fs.writeFileString(path.join(cwd, name), content);
    yield* Effect.forEach(Rec.toEntries(files), write, { concurrency: 1, discard: true });
  });

/** @hime5 oxlint-plugin-decision.test.cloudflare.asks-only-added-rule */
const asksOnlyTheAddedRule = Effect.scoped(
  Effect.gen(function* test() {
    const env = yield* cloudflareEnv("yes");
    const cwd = yield* writeProject({ "log.js": SOURCE });
    const lint = runOxlint({
      cwd,
      args: ["--format", "unix", "-c", "oxlint.config.ts", "log.js"],
      env,
    });
    yield* rewriteConfig(cwd, [callRule]).pipe(Effect.andThen(lint));
    yield* rewriteConfig(cwd, [callRule, otherRule]);
    const run = yield* lint;
    strictEqual(decisionLines(run).length, BOTH, outputOf(run));
    const asked = yield* loggedRuns.pipe(Effect.map(questionsOf));
    strictEqual(asked.length, BOTH);
    assertInclude(
      Option.getOrElse(Arr.last(asked), () => ""),
      otherRule.question,
    );
  }),
);

layer(nodeServices, { excludeTestServices: true })("the cloudflare provider", (it) => {
  it.effect("reports a yes answer", () => withCloudflare(reportsYes), TIMEOUT);

  it.effect(
    "asks the Workers AI decision model directly",
    () => withCloudflare(sendsTheGatewayRequest),
    TIMEOUT,
  );

  it.effect(
    "enables AI Gateway log collection when CLOUDFLARE_AI_GATEWAY_COLLECT_LOG is true",
    () => withCloudflare(enablesLogCollection),
    TIMEOUT,
  );

  it.effect(
    "sends the repository and where it runs to the configured gateway",
    () => withCloudflare(namesTheCaller),
    TIMEOUT,
  );

  it.effect("passes on a no answer", () => withCloudflare(passesOnNo), TIMEOUT);

  it.effect(
    "warns with the Cloudflare error message",
    () => withCloudflare(warnsOnDenied),
    TIMEOUT,
  );

  it.effect(
    "asks each match with only its own snippet",
    () => withCloudflare(asksEachMatchWithItsSnippet),
    TIMEOUT,
  );

  it.effect("retries a rate limited request", () => withCloudflare(retriesRateLimits), TIMEOUT);

  it.effect(
    "stops asking without failing CI once the spend limit is hit",
    () => withCloudflare(stopsAskingOnceTheSpendLimitIsHit),
    TIMEOUT,
  );

  it.effect(
    "asks only the added rule when the other answers are cached",
    () => withCloudflare(asksOnlyTheAddedRule),
    TIMEOUT,
  );
});
