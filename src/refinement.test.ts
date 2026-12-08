import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/node-repo/text";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Order,
  Schema,
  String as Str,
  pipe,
} from "effect";

import type { CiBehavior } from "#/decision/index.ts";

import { FAILED, TIMEOUT, outputOf, withMock } from "./fixtures.test.support.ts";
import type { MockTest } from "./fixtures.test.support.ts";
import {
  LARGE_SOURCE,
  SOURCE,
  cacheEntries,
  fileRule,
  lineOf,
  locationProject,
} from "./location-fixture.test.support.ts";
import { loggedRequests } from "./mock-typesafe.test.support.ts";
import { firstSpan } from "./oxlint.test.support.ts";
import type { TestError } from "./oxlint.test.support.ts";

/**
 * Line a finding sits on before its location is refined, the start of the file.
 * @hime5 oxlint-plugin-decision.test.refinement.first-line
 */
const FIRST_LINE = 1;

/**
 * Line of the offending call in the small source, which a retried location answer must point to.
 * @hime5 oxlint-plugin-decision.test.refinement.call-line
 */
const CALL_LINE = 4;

/**
 * Line inside the large source that a successful range refinement narrows the finding down to.
 * @hime5 oxlint-plugin-decision.test.refinement.refined-line
 */
const REFINED_LINE = 604;

/**
 * Count reported when a cache entry holds no choice answer and is left uncorrupted.
 * @hime5 oxlint-plugin-decision.test.refinement.none
 */
const NONE = 0;

/**
 * Count of one, used for the distinct request states, a corrupted cache entry and findings kept
 * when CI skips.
 * @hime5 oxlint-plugin-decision.test.refinement.one
 */
const ONE = 1;

/**
 * Count of two, the requests a location plus one refinement make and the findings kept when CI
 * fails.
 * @hime5 oxlint-plugin-decision.test.refinement.two
 */
const TWO = 2;

/**
 * Requests expected when a malformed refinement answer is asked for again on the next run.
 * @hime5 oxlint-plugin-decision.test.refinement.three
 */
const THREE = 3;

/**
 * Requests expected after corrupted cached refinement answers are fetched again.
 * @hime5 oxlint-plugin-decision.test.refinement.four
 */
const FOUR = 4;

/**
 * Deadline short enough that the slow mock refinement times out.
 * @hime5 oxlint-plugin-decision.test.refinement.short-timeout-ms
 */
const SHORT_TIMEOUT_MS = 5000;

/**
 * Deadline long enough that only an HTTP error, not a timeout, can fail the refinement.
 * @hime5 oxlint-plugin-decision.test.refinement.long-timeout-ms
 */
const LONG_TIMEOUT_MS = 60_000;

/**
 * Scenario where refining a location fails, with the CI behavior, mock token, expected reason and
 * findings reported.
 */
interface FailedRefinement {
  readonly ci: CiBehavior;
  readonly token: string;
  readonly reason: string;
  readonly reported: number;
  readonly timeoutMs: number;
}

/**
 * Scenario where the model returns a malformed location answer once, with the line and request
 * count expected after the retry.
 */
interface MissingOnce {
  readonly token: string;
  readonly text: string;
  readonly line: number;
  readonly requests: number;
}

/**
 * Checks that a large file's finding is narrowed to the refined line with one shared state, and
 * that a second run is served from the cache.
 * @hime5 oxlint-plugin-decision.test.refinement.refines
 */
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

/**
 * Checks that when a refinement fails with HTTP 401, the findings of later rules are still reported
 * alongside the error.
 * @hime5 oxlint-plugin-decision.test.refinement.keeps-later-findings
 */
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

/**
 * Combinations of CI behavior and failure cause (401 or timeout) under which the unrefined finding
 * must survive.
 * @hime5 oxlint-plugin-decision.test.refinement.failed-refinements
 */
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

/**
 * Builds a test that a failed refinement keeps the finding on its first line and reports the
 * failure reason.
 */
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

/**
 * Cases of a location answer and of a refinement answer that are malformed once and then answered
 * properly.
 * @hime5 oxlint-plugin-decision.test.refinement.missing-once
 */
const missingOnce: readonly MissingOnce[] = [
  { token: "location-missing-once", text: SOURCE, line: CALL_LINE, requests: TWO },
  { token: "refinement-missing-once", text: LARGE_SOURCE, line: REFINED_LINE, requests: THREE },
];

/**
 * Builds a test that a malformed answer falls back to the first line and is asked again on the next
 * run.
 */
const retriesMalformed = ({ token, text, line, requests }: MissingOnce): MockTest =>
  Effect.scoped(
    Effect.gen(function* test() {
      const project = yield* locationProject({ text, token });
      deepStrictEqual(lineOf((yield* project.lint).diagnostics), Option.some(FIRST_LINE));
      deepStrictEqual(lineOf((yield* project.lint).diagnostics), Option.some(line));
      strictEqual((yield* loggedRequests).length, requests);
    }),
  );

/** Shape of a cache file on disk, read and rewritten to plant a bad choice. */
const CachedAnswer = Schema.fromJsonString(
  Schema.Struct({ model: Schema.String, answer: Schema.Struct({ type: Schema.String }) }),
);

/**
 * Rewrites a cached choice answer to point at a line that does not exist, reporting whether it
 * changed the file.
 */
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

/**
 * Checks that refinement answers corrupted on disk are discarded and requested again, still
 * reaching the refined line.
 * @hime5 oxlint-plugin-decision.test.refinement.retries-corrupt-cache
 */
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
