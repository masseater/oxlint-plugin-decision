import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, Layer, Path, Record as Rec, Schema, Stream, pipe } from "effect";
import { ChildProcess } from "effect/process";

import { OFF_IN_CI } from "#/decision/index.ts";
import type { JudgedText } from "#/judge-code/index.ts";

import { MockCloudflareLayer, cloudflareEnv, loggedRuns } from "./mock-cloudflare.test.support.ts";
import type { MockCloudflare } from "./mock-cloudflare.test.support.ts";
import { inheritedEnv, removeCache, writeProject } from "./oxlint.test.support.ts";
import type { Services, TestError } from "./oxlint.test.support.ts";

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

const decodeJudged = Schema.decodeUnknownEffect(Schema.fromJsonString(Judged));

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
});
