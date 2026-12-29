import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { diagnosticsIn, outputOf } from "@r_masseater/oxlint-trial/findings";
import { lint, makeProject } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import {
  yes,
  answering,
  choose,
  inTurn,
  lineWith,
  replying,
} from "@r_masseater/oxlint-trial/replies";
import { replaceAnswers } from "@r_masseater/oxlint-trial/saved-answers";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { FILE_RULE, FILE_RULE_SETUP, LOG_CALL, SOURCE } from "./file-rule.test.fixture.ts";

type Replier = ReturnType<typeof answering>;

/** @hime5 oxlint-plugin-decision.test.refinement.file-lint */
interface FileLint {
  readonly replies: Effect.Effect<Replier>;
  readonly text?: string;
  readonly setup?: object;
  readonly rules?: Readonly<Record<string, string>>;
}

/** @hime5 oxlint-plugin-decision.test.refinement.padding-lines */
const PADDING_LINES = 600;

/** @hime5 oxlint-plugin-decision.test.refinement.large-source */
const LARGE_SOURCE = `${Str.repeat(PADDING_LINES)("// Context\n")}${SOURCE}`;

const findsTheCall = answering((asked) => {
  if (asked.type === "choice") {
    return choose({ choice: lineWith(asked, LOG_CALL), probability: 0.99 });
  }
  return yes();
});

const projectWith = Effect.fn(function* projectWith({
  replies,
  text = LARGE_SOURCE,
  setup = {},
  ...severities
}: FileLint) {
  const reply = yield* replies;
  const { env, requests } = yield* fakeProvider(reply);
  const cwd = yield* makeProject({
    files: { "source.ts": text },
    setup: { ...FILE_RULE_SETUP, ...setup },
    ...severities,
  });
  const lintFile = Effect.gen(function* lintFile() {
    const run = yield* lint(cwd, { env: { ...env, CI: "1" }, format: "json" });
    const findings = yield* diagnosticsIn(run);
    const { length } = yield* requests;
    const line = pipe(
      Arr.head(findings),
      Option.map(({ span }) => span.line),
      Option.getOrNull,
    );
    return { run, findings, seen: { line, reported: findings.length, requests: length } };
  });
  return { cwd, requests, lintFile };
});

const refines = Effect.fn(function* test() {
  const { requests, lintFile } = yield* projectWith({ replies: Effect.succeed(findsTheCall) });
  const first = yield* lintFile;
  strictEqual(first.run.exit, "failed");
  deepStrictEqual(first.seen, { line: 604, reported: 1, requests: 3 });
  const received = yield* requests;
  const states = pipe(
    received,
    Arr.map(({ state }) => state),
    Arr.dedupe,
  );
  deepStrictEqual({ states: states.length }, { states: 2 });
  const second = yield* lintFile;
  deepStrictEqual(second.findings, first.findings);
  deepStrictEqual(second.seen, first.seen);
});

/** @hime5 oxlint-plugin-decision.test.refinement.two-functions */
const TWO_FUNCTIONS = `function short() {\n${LOG_CALL}\n}\nfunction long() {\n${Str.repeat(PADDING_LINES)("// Context\n")}${LOG_CALL}\n}\n`;

const refinesOnlyTheLong = Effect.fn(function* test() {
  const { id, question, location } = FILE_RULE;
  const { lintFile } = yield* projectWith({
    text: TWO_FUNCTIONS,
    replies: Effect.succeed(findsTheCall),
    setup: { rules: [{ id, question, location, target: "function" }] },
  });
  const { run, findings } = yield* lintFile;
  const lines = pipe(
    findings,
    Arr.map(({ span: { line } }) => ({ line })),
  );
  deepStrictEqual(lines, [{ line: 2 }, { line: 605 }], outputOf(run));
});

const refused = replying({ status: 401, json: { detail: { message: "bad key" } } });

const outOfCredit = replying({ status: 402, json: { detail: { message: "Payment required" } } });

const silent: Replier = () => Effect.never;

const leftOut = replying({ json: { model: "jev-latest", answers: {} } });

const keepsLaterFindings = Effect.fn(function* test() {
  const { lintFile } = yield* projectWith({
    replies: inTurn([findsTheCall, findsTheCall, refused], findsTheCall),
    setup: { rules: [FILE_RULE, { ...FILE_RULE, id: "another-file-rule" }] },
  });
  const { run, findings, seen } = yield* lintFile;
  strictEqual(run.exit, "failed");
  deepStrictEqual(
    pipe(
      findings,
      Arr.map(({ message, span }) => ({
        about: pipe(Str.split(message, "]"), Arr.headNonEmpty),
        line: span.line,
      })),
    ),
    [
      { about: "[no-personal-data", line: 1 },
      { about: "[another-file-rule", line: 1 },
      {
        about:
          "oxlint-plugin-decision: typesafe/jev-latest: http 401: bad key while locating [no-personal-data",
        line: 1,
      },
    ],
  );
  deepStrictEqual(seen, { line: 1, reported: 3, requests: 3 });
});

/** @hime5 oxlint-plugin-decision.test.refinement.failed-refinement */
interface FailedRefinement {
  readonly token: string;
  readonly reason: string;
  readonly timeoutMs: number;
  readonly requests: number;
  readonly ci: string;
  readonly reported: number;
}

/** @hime5 oxlint-plugin-decision.test.refinement.failing-replies */
const FAILING_REPLIES: Readonly<Record<string, readonly Replier[]>> = {
  "location-fails": [findsTheCall, refused],
  "location-slow": [findsTheCall, silent],
  "location-spent": [findsTheCall, outOfCredit],
  "refinement-fails": [findsTheCall, findsTheCall, refused],
  "refinement-slow": [findsTheCall, findsTheCall, silent],
  "location-missing-once": [findsTheCall, leftOut],
  "refinement-missing-once": [findsTheCall, findsTheCall, leftOut],
};

const repliesFor = (token: string): Effect.Effect<Replier> =>
  inTurn(FAILING_REPLIES[token] ?? [], findsTheCall);

/** @hime5 oxlint-plugin-decision.test.refinement.failed-refinements */
const failedRefinements: readonly FailedRefinement[] = pipe(
  [
    { token: "location-fails", reason: "401", timeoutMs: 60_000, requests: 2 },
    { token: "location-slow", reason: "timeout", timeoutMs: 5000, requests: 2 },
    { token: "refinement-fails", reason: "401", timeoutMs: 60_000, requests: 3 },
    { token: "refinement-slow", reason: "timeout", timeoutMs: 5000, requests: 3 },
  ],
  Arr.flatMap((failure): readonly FailedRefinement[] => [
    { ...failure, ci: "fail", reported: 2 },
    { ...failure, ci: "skip", reported: 1 },
  ]),
);

const preservesFinding = Effect.fn(function* test({
  ci,
  token,
  reason,
  reported,
  timeoutMs,
  requests,
}: FailedRefinement) {
  const { lintFile } = yield* projectWith({
    replies: repliesFor(token),
    setup: { ci, timeoutMs },
  });
  const { run, seen } = yield* lintFile;
  strictEqual(run.exit, "failed", outputOf(run));
  assertInclude(outputOf(run), reason);
  deepStrictEqual(seen, { line: 1, reported, requests });
});

/** @hime5 oxlint-plugin-decision.test.refinement.warned */
const WARNED = [
  { name: "a refused key", token: "location-fails", reason: "401", ci: "fail", exit: "failed" },
  { name: "a refused key", token: "location-fails", reason: "401", ci: "skip", exit: "passed" },
  { name: "spent credit", token: "location-spent", reason: "402", ci: "fail", exit: "passed" },
] as const;

const endsForAWarning = Effect.fn(function* test({
  token,
  reason,
  ci,
  exit,
}: (typeof WARNED)[number]) {
  const { lintFile } = yield* projectWith({
    replies: repliesFor(token),
    setup: { ci },
    rules: { [`decision/${FILE_RULE.id}`]: "warn" },
  });
  const { run, seen } = yield* lintFile;
  deepStrictEqual(
    {
      exit: run.exit,
      line: seen.line,
      isOnlyWarned: Str.includes("so it is reported where the code starts")(run.stderr),
      failsTheRun: Str.includes("so the run fails")(run.stderr),
    },
    { exit, line: 1, isOnlyWarned: exit === "passed", failsTheRun: exit === "failed" },
    outputOf(run),
  );
  assertInclude(outputOf(run), reason);
});

const sharesTheTime = Effect.fn(function* test() {
  const { lintFile } = yield* projectWith({
    text: SOURCE,
    replies: Effect.succeed((received) => Effect.delay(findsTheCall(received), "3 seconds")),
    setup: { ci: "skip", timeoutMs: 5000 },
  });
  const { run, seen } = yield* lintFile;
  deepStrictEqual(seen, { line: 1, reported: 1, requests: 2 });
  strictEqual(
    run.stderr,
    "oxlint-plugin-decision: the decision model did not answer where a violation is, so it is reported where the code starts: typesafe/jev-latest: timeout (first in source.ts)\n",
  );
});

/** @hime5 oxlint-plugin-decision.test.refinement.missing-once */
const missingOnce = [
  { token: "location-missing-once", text: SOURCE, line: 4, requests: 3 },
  { token: "refinement-missing-once", text: LARGE_SOURCE, line: 604, requests: 4 },
];

const retriesMalformed = Effect.fn(function* test({
  token,
  text,
  line,
  requests,
}: Readonly<(typeof missingOnce)[number]>) {
  const { lintFile } = yield* projectWith({ text, replies: repliesFor(token) });
  const first = yield* lintFile;
  deepStrictEqual({ line: first.seen.line }, { line: 1 });
  const second = yield* lintFile;
  deepStrictEqual(second.seen, { line, reported: 1, requests });
});

const retriesCorruptCache = Effect.fn(function* test() {
  const { cwd, lintFile } = yield* projectWith({ replies: Effect.succeed(findsTheCall) });
  const first = yield* lintFile;
  deepStrictEqual(first.seen, { line: 604, reported: 1, requests: 3 });
  const replaced = yield* replaceAnswers(cwd, "choice", { type: "choice", choice: "L999999" });
  deepStrictEqual({ replaced }, { replaced: 2 });
  const second = yield* lintFile;
  deepStrictEqual(second.seen, { line: 604, reported: 1, requests: 5 });
});

layer(nodeServices, { excludeTestServices: true })("refining a large file's location", (it) => {
  it.effect("narrows a range with full context and caches every request", refines);

  it.effect("goes on after the call in a short function is found", refinesOnlyTheLong);

  it.effect(
    "keeps later findings when a refinement fails, without more requests",
    keepsLaterFindings,
  );

  it.effect.each(failedRefinements)(
    "keeps the finding when refinement fails (%o)",
    preservesFinding,
  );

  it.effect.each(WARNED)(
    "leaves a run with only a warning $exit after $name when ci is $ci",
    endsForAWarning,
  );

  it.effect("has only the time that the rule's own question left", sharesTheTime);

  it.effect.each(missingOnce)(
    "retries a malformed location answer on the next run (%o)",
    retriesMalformed,
  );

  it.effect("retries malformed refinement answers already on disk", retriesCorruptCache);
});
