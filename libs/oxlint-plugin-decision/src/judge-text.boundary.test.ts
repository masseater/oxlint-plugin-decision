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
  Layer,
  Number as Num,
  Option,
  Path,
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

import { OFF_IN_CI, PREFIX } from "#/decision/index.ts";

/** @hime5 oxlint-plugin-decision.test.judge-text.passed-env */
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

/** @hime5 oxlint-plugin-decision.test.judge-text.services */
type Services = FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner;

/** @hime5 oxlint-plugin-decision.test.judge-text.test-error */
type TestError =
  | PlatformError
  | Schema.SchemaError
  | Config.ConfigError
  | HttpServerError.ServeError;

/** @hime5 oxlint-plugin-decision.test.judge-text.unauthorized */
const UNAUTHORIZED = 401;
/** @hime5 oxlint-plugin-decision.test.judge-text.too-many-requests */
const TOO_MANY_REQUESTS = 429;
/** @hime5 oxlint-plugin-decision.test.judge-text.no-hits */
const NO_HITS = 0;
/** @hime5 oxlint-plugin-decision.test.judge-text.first-hit */
const FIRST_HIT = 1;
/** @hime5 oxlint-plugin-decision.test.judge-text.likely */
const LIKELY = 0.95;
/** @hime5 oxlint-plugin-decision.test.judge-text.unlikely */
const UNLIKELY = 0.05;
/** @hime5 oxlint-plugin-decision.test.judge-text.cache-dir */
const CACHE_DIR = `node_modules/.cache/${PREFIX}`;

/** @hime5 oxlint-plugin-decision.test.judge-text.criteria */
const Criteria = Schema.Record(Schema.String, Schema.NullOr(Schema.String));

/** @hime5 oxlint-plugin-decision.test.judge-text.question */
const Question = Schema.Struct({
  type: Schema.String,
  instructions: Schema.String,
  criteria: Schema.optional(Criteria),
});

/** @hime5 oxlint-plugin-decision.test.judge-text.run-body */
const RunBody = Schema.Struct({
  model: Schema.String,
  state: Schema.Unknown,
  questions: Schema.Record(Schema.String, Question),
});

type Body = typeof RunBody.Type;

/** @hime5 oxlint-plugin-decision.test.judge-text.logged-run */
interface LoggedRun {
  readonly url: string;
  readonly authorization: string;
  readonly gateway: string;
  readonly collectLog: string;
  readonly metadata: string;
  readonly body: Body;
}

/** @hime5 oxlint-plugin-decision.test.judge-text.mock-shape */
interface MockShape {
  readonly log: Ref.Ref<readonly LoggedRun[]>;
  readonly hits: Ref.Ref<number>;
  readonly baseURL: string;
}

class MockCloudflare extends Context.Service<MockCloudflare, MockShape>()(
  "@r_masseater/oxlint-plugin-decision/judge-text.boundary.test/MockCloudflare",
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

/** @hime5 oxlint-plugin-decision.test.judge-text.mock-live */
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

/** @hime5 oxlint-plugin-decision.test.judge-text.routes */
const routes = Layer.unwrap(
  Effect.gen(function* serve() {
    const state = yield* MockCloudflare;
    return HttpRouter.serve(
      HttpRouter.add("POST", "/client/v4/accounts/:account/ai/run/*", handler(state)),
      { disableLogger: true, disableListenLog: true },
    );
  }),
);

/** @hime5 oxlint-plugin-decision.test.judge-text.mock-cloudflare-layer */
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

const removeCache = (root: string): Effect.Effect<void, PlatformError, Services> =>
  Effect.gen(function* remove() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.remove(path.join(root, CACHE_DIR), { recursive: true, force: true });
  });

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

/** @hime5 oxlint-plugin-decision.test.judge-text.timeout */
const TIMEOUT = 60_000;

/** @hime5 oxlint-plugin-decision.test.judge-text.one-ask */
const ONE_ASK = 1;

/** @hime5 oxlint-plugin-decision.test.judge-text.first-line */
const FIRST_LINE = 1;

/** @hime5 oxlint-plugin-decision.test.judge-text.violation-schema */
const Violation = Schema.Struct({ status: Schema.Literal("violation"), line: Schema.Int });

/** @hime5 oxlint-plugin-decision.test.judge-text.passed-schema */
const Passed = Schema.Struct({ status: Schema.Literal("pass") });

/** @hime5 oxlint-plugin-decision.test.judge-text.unknown-schema */
const Unknown = Schema.Struct({ status: Schema.Literal("unknown"), reason: Schema.String });

/** @hime5 oxlint-plugin-decision.test.judge-text.judged-schema */
const Judged = Schema.Union([Violation, Passed, Unknown]);

type JudgedText = typeof Judged.Type;

const decodeJudged = Schema.decodeUnknownEffect(Schema.fromJsonString(Judged));

const runnerSource = (dist: string, text: string): string => `
import { judgeText } from ${toJson(dist)};

const judged = judgeText({
  rule: {
    id: "log-note",
    question: "Does this note record finished work instead of standing rules?",
    cutoffOffset: -0.1,
  },
  text: ${toJson(text)},
  model: "cloudflare/@cf/cloudflare/clef-flash",
  timeoutMs: 60_000,
});
process.stdout.write(JSON.stringify(judged) + "\\n");
`;

const writeRunner = (
  text: string,
): Effect.Effect<string, PlatformError, FileSystem.FileSystem | Path.Path | Scope.Scope> =>
  Effect.gen(function* prepare() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const dist = path.join(import.meta.dirname, "..", "dist", "index.mjs");
    const runnerDir = yield* fs.makeTempDirectoryScoped({ prefix: "judge-text-runner-" });
    const script = path.join(runnerDir, "run.mjs");
    yield* fs.writeFileString(script, runnerSource(dist, text));
    return script;
  });

const judgeIn = (
  cwd: string,
  call: { readonly text: string; readonly env: Readonly<Record<string, string>> },
): Effect.Effect<JudgedText, TestError, Services> =>
  Effect.scoped(
    Effect.gen(function* run() {
      const script = yield* writeRunner(call.text);
      const inherited = yield* inheritedEnv;
      const handle = yield* ChildProcess.make(process.execPath, [script], {
        cwd,
        env: { ...inherited, ...call.env },
        extendEnv: false,
      });
      const stdout = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
      yield* handle.exitCode;
      return yield* decodeJudged(stdout);
    }),
  );

const judge = (
  text: string,
  token: string,
  cwd?: string,
): Effect.Effect<JudgedText, TestError, Services | MockCloudflare> =>
  Effect.scoped(
    Effect.gen(function* judging() {
      const env = yield* cloudflareEnv(token);
      const dir = cwd ?? (yield* writeProject({}));
      return yield* judgeIn(dir, { text, env });
    }),
  );

const withCloudflare = <Value>(
  effect: Effect.Effect<Value, TestError, Services | MockCloudflare>,
): Effect.Effect<Value, TestError, Services> =>
  MockCloudflareLayer.pipe(
    Layer.build,
    Effect.flatMap((context) => Effect.provideContext(effect, context)),
    Effect.scoped,
  );

/** @hime5 oxlint-plugin-decision.test.judge-text.reports-yes-as-violation */
const reportsAYesAsAViolation = Effect.gen(function* test() {
  const judged = yield* judge("Done: moved the parser on 2026-11-29.\n", "yes");
  deepStrictEqual(judged, { status: "violation", line: FIRST_LINE });
  const runs = yield* loggedRuns;
  deepStrictEqual(
    pipe(
      runs,
      Arr.map(({ body }) => Rec.keys(body.questions)),
    ),
    [["s0", "s0_location"]],
  );
});

/** @hime5 oxlint-plugin-decision.test.judge-text.passes-no */
const passesANo = Effect.gen(function* test() {
  const judged = yield* judge("Keep the parser in one file for every format.\n", "no");
  deepStrictEqual(judged, { status: "pass" });
  deepStrictEqual((yield* loggedRuns).length, ONE_ASK);
});

/** @hime5 oxlint-plugin-decision.test.judge-text.fails-soft-when-denied */
const failsSoftWhenDenied = Effect.gen(function* test() {
  const judged = yield* judge("Another note about finished work.\n", "denied");
  deepStrictEqual(judged.status, "unknown");
});

/** @hime5 oxlint-plugin-decision.test.judge-text.asks-once-for-same-text */
const asksOnceForTheSameText = Effect.scoped(
  Effect.gen(function* test() {
    const dir = yield* writeProject({});
    const first = yield* judge("A third note about finished work.\n", "yes", dir);
    const second = yield* judge("A third note about finished work.\n", "yes", dir);
    deepStrictEqual(second, first);
    deepStrictEqual((yield* loggedRuns).length, ONE_ASK);
    yield* removeCache(dir);
  }),
);

/** @hime5 oxlint-plugin-decision.test.judge-text.missing-env */
const missingEnv = Effect.scoped(
  Effect.gen(function* test() {
    const dir = yield* writeProject({});
    const judged = yield* judgeIn(dir, { text: "A note.\n", env: {} });
    deepStrictEqual(judged, {
      status: "unknown",
      reason: "CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID is not set",
    });
  }),
);

/** @hime5 oxlint-plugin-decision.test.judge-text.off-in-ci */
const offInCi = Effect.scoped(
  Effect.gen(function* test() {
    const dir = yield* writeProject({});
    const judged = yield* judgeIn(dir, { text: "A note.\n", env: { CI: "1" } });
    deepStrictEqual(judged, { status: "unknown", reason: OFF_IN_CI });
  }),
);

/** @hime5 oxlint-plugin-decision.test.judge-text.switched-off */
const switchedOff = Effect.scoped(
  Effect.gen(function* test() {
    const dir = yield* writeProject({});
    const judged = yield* judgeIn(dir, {
      text: "A note.\n",
      env: { OXLINT_PLUGIN_DECISION: "off" },
    });
    deepStrictEqual(judged, {
      status: "unknown",
      reason: "OXLINT_PLUGIN_DECISION is off, so no decision model is asked.",
    });
  }),
);

layer(nodeServices, { excludeTestServices: true })("judgeText", (it) => {
  it.effect(
    "reports a yes answer as a violation with a line",
    () => withCloudflare(reportsAYesAsAViolation),
    TIMEOUT,
  );

  it.effect("passes a no answer", () => withCloudflare(passesANo), TIMEOUT);

  it.effect(
    "returns unknown when the call is refused",
    () => withCloudflare(failsSoftWhenDenied),
    TIMEOUT,
  );

  it.effect(
    "asks the model once for the same text",
    () => withCloudflare(asksOnceForTheSameText),
    TIMEOUT,
  );

  it.effect("returns unknown when the credentials are not set", () => missingEnv);

  it.effect("asks no model by default under CI", () => offInCi);

  it.effect("asks no model while OXLINT_PLUGIN_DECISION is off", () => switchedOff);
});
