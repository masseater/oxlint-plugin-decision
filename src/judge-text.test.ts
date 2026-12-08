import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, Layer, Path, Record as Rec, Schema, Stream, pipe } from "effect";
import { ChildProcess } from "effect/process";

import type { JudgedText } from "#/judge-code/index.ts";

import { MockCloudflareLayer, cloudflareEnv, loggedRuns } from "./mock-cloudflare.test.support.ts";
import type { MockCloudflare } from "./mock-cloudflare.test.support.ts";
import { inheritedEnv, removeCache, writeProject } from "./oxlint.test.support.ts";
import type { Services, TestError } from "./oxlint.test.support.ts";

/**
 * Time limit for each case, which starts a child process and a mock Cloudflare server.
 * @hime5 oxlint-plugin-decision.test.judge-text.timeout
 */
const TIMEOUT = 60_000;

/**
 * Number of model runs expected when the cache answers a repeated question.
 * @hime5 oxlint-plugin-decision.test.judge-text.one-ask
 */
const ONE_ASK = 1;

/**
 * Line on which the judged one-line text is reported as a violation.
 * @hime5 oxlint-plugin-decision.test.judge-text.first-line
 */
const FIRST_LINE = 1;

/** Shape of a judged result that reports a rule violation at a line. */
const Violation = Schema.Struct({ status: Schema.Literal("violation"), line: Schema.Int });

/** Shape of a judged result where the text follows the rule. */
const Passed = Schema.Struct({ status: Schema.Literal("pass") });

/** Shape of a judged result that could not be decided, with the reason. */
const Unknown = Schema.Struct({ status: Schema.Literal("unknown"), reason: Schema.String });

/** Any result the judging child process can print. */
const Judged = Schema.Union([Violation, Passed, Unknown]);

/** Reads the JSON the judging child process prints into a judged result. */
const decodeJudged = Schema.decodeUnknownEffect(Schema.fromJsonString(Judged));

/** Judges text in a child process run in a directory with only the given environment. */
const judgeIn = (
  cwd: string,
  call: { readonly text: string; readonly env: Readonly<Record<string, string>> },
): Effect.Effect<JudgedText, TestError, Services> =>
  Effect.scoped(
    Effect.gen(function* run() {
      const path = yield* Path.Path;
      const script = path.join(import.meta.dirname, "judge-text-run.test.support.ts");
      const inherited = yield* inheritedEnv;
      const handle = yield* ChildProcess.make(process.execPath, [script, call.text], {
        cwd,
        env: { ...inherited, ...call.env },
        extendEnv: false,
      });
      const stdout = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
      yield* handle.exitCode;
      return yield* decodeJudged(stdout);
    }),
  );

/** Judges text against a mock Cloudflare model that answers with the given token. */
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

/** Runs a case with a mock Cloudflare server it can query and that stops afterwards. */
const withCloudflare = <Value>(
  effect: Effect.Effect<Value, TestError, Services | MockCloudflare>,
): Effect.Effect<Value, TestError, Services> =>
  MockCloudflareLayer.pipe(
    Layer.build,
    Effect.flatMap((context) => Effect.provideContext(effect, context)),
    Effect.scoped,
  );

/**
 * Checks that a yes answer becomes a violation on the first line and that the model is asked for
 * the answer and its location.
 * @hime5 oxlint-plugin-decision.test.judge-text.reports-yes-as-violation
 */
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

/**
 * Checks that a no answer passes and costs a single model run.
 * @hime5 oxlint-plugin-decision.test.judge-text.passes-no
 */
const passesANo = Effect.gen(function* test() {
  const judged = yield* judge("Keep the parser in one file for every format.\n", "no");
  deepStrictEqual(judged, { status: "pass" });
  deepStrictEqual((yield* loggedRuns).length, ONE_ASK);
});

/**
 * Checks that a refused model call yields an undecided result instead of failing lint.
 * @hime5 oxlint-plugin-decision.test.judge-text.fails-soft-when-denied
 */
const failsSoftWhenDenied = Effect.gen(function* test() {
  const judged = yield* judge("Another note about finished work.\n", "denied");
  deepStrictEqual(judged.status, "unknown");
});

/**
 * Checks that judging the same text twice in a project reuses the cached answer.
 * @hime5 oxlint-plugin-decision.test.judge-text.asks-once-for-same-text
 */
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

/**
 * Checks that judging without Cloudflare credentials reports which variables are missing.
 * @hime5 oxlint-plugin-decision.test.judge-text.missing-env
 */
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
});
