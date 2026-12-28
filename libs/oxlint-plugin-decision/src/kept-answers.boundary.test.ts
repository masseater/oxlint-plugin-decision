import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual } from "@effect/vitest/utils";
import { outputOf, placesIn } from "@r_masseater/oxlint-trial/findings";
import { lint, makeProject, writeFiles } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, yesIf } from "@r_masseater/oxlint-trial/replies";
import {
  labelAnotherLayout,
  savedAnswersIn,
  whileLocked,
} from "@r_masseater/oxlint-trial/saved-answers";
import { Array as Arr, Effect, FileSystem, String as Str, pipe } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

type Replier = ReturnType<typeof answering>;

/** @hime5 oxlint-plugin-decision.test.kept-answers.setup */
const SETUP = { timeoutMs: 60_000, rules: [LOG_RULE] };

/** @hime5 oxlint-plugin-decision.test.kept-answers.two */
const TWO = "log(1);\nlog(2);\n";

/** @hime5 oxlint-plugin-decision.test.kept-answers.three */
const THREE = `${TWO}log(3);\n`;

/** @hime5 oxlint-plugin-decision.test.kept-answers.four */
const FOUR = `${THREE}log(4);\n`;

const findsLogs = answering(({ snippet }) => yesIf(Str.startsWith("log(")(snippet)));

const keptProject = Effect.fn(function* keptProject(
  files: Readonly<Record<string, string>>,
  reply: Replier = findsLogs,
  setup: object = SETUP,
) {
  const { env, asked } = yield* fakeProvider(reply);
  const cwd = yield* makeProject({ files, setup });
  const lintProject = Effect.gen(function* lintProject() {
    const run = yield* lint(cwd, { env });
    const { length } = yield* asked;
    return { run, seen: { findings: placesIn(run).length, asked: length } };
  });
  return { cwd, env, asked, lintProject };
});

const movedCalls = Effect.fn(function* test() {
  const { cwd, lintProject } = yield* keptProject({ "a.js": FOUR });
  const first = yield* lintProject;
  yield* writeFiles(cwd, { "a.js": `log(0);\n${FOUR}`, "b.js": THREE });
  const second = yield* lintProject;
  deepStrictEqual(
    { first: first.seen, second: second.seen },
    { first: { findings: 4, asked: 4 }, second: { findings: 8, asked: 5 } },
  );
});

const repeatedCalls = Effect.fn(function* test() {
  const { lintProject } = yield* keptProject({ "a.js": "log(1);\nlog(1);\nlog(1);\n" });
  const { run, seen } = yield* lintProject;
  deepStrictEqual(placesIn(run), ["a.js:1:1", "a.js:2:1", "a.js:3:1"], outputOf(run));
  deepStrictEqual(seen, { findings: 3, asked: 1 });
});

const parallelRuns = Effect.fn(function* test() {
  const { asked, lintProject } = yield* keptProject(
    { "a.js": TWO, "b.js": THREE, "c.js": FOUR },
    (received) => Effect.delay(findsLogs(received), "300 millis"),
  );
  const runs = yield* Effect.all([lintProject, lintProject, lintProject, lintProject], {
    concurrency: "unbounded",
  });
  const { length } = yield* asked;
  const found = { findings: 9 };
  deepStrictEqual(
    {
      asked: length,
      runs: pipe(
        runs,
        Arr.map(({ seen }) => ({ findings: seen.findings })),
      ),
    },
    { asked: 4, runs: [found, found, found, found] },
  );
});

const lateAnswer = Effect.fn(function* test() {
  const { lintProject } = yield* keptProject(
    { "a.js": "log(1);\n", "b.js": "log(2);\n" },
    (received) => Effect.delay(findsLogs(received), "3 seconds"),
    { ...SETUP, timeoutMs: 2000 },
  );
  const first = yield* lintProject;
  const second = yield* lintProject;
  deepStrictEqual(
    { first: first.seen, second: second.seen },
    { first: { findings: 0, asked: 2 }, second: { findings: 1, asked: 3 } },
    outputOf(first.run),
  );
  assertInclude(first.run.stderr, "timeout");
});

layer(nodeServices, { excludeTestServices: true })("a saved answer", (it) => {
  it.effect("is used wherever the same code is found again", movedCalls);

  it.effect("is asked for once when a file repeats the code", repeatedCalls);

  it.effect("is asked for once by runs that work at the same time", parallelRuns);

  it.effect("is kept when it comes after the time of its file", lateAnswer);
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.not-saved */
const NOT_SAVED = "answers are not saved";

/** @hime5 oxlint-plugin-decision.test.kept-answers.not-a-database */
const NOT_A_DATABASE = "not a database";

/** @hime5 oxlint-plugin-decision.test.kept-answers.saved */
const SAVED = savedAnswersIn(".");

/** @hime5 oxlint-plugin-decision.test.kept-answers.obstacles */
const OBSTACLES = [
  { name: "is not a database", file: SAVED.file, warning: "" },
  { name: "has no folder to be in", file: SAVED.folder, warning: NOT_SAVED },
] as const;

const unusable = Effect.fn(function* test({ file, warning }: (typeof OBSTACLES)[number]) {
  const files = { "a.js": TWO, "b.js": FOUR, [file]: NOT_A_DATABASE };
  const { lintProject } = yield* keptProject(files);
  const { run, seen } = yield* lintProject;
  deepStrictEqual(seen, { findings: 6, asked: 4 }, outputOf(run));
  assertInclude(run.stderr, warning);
});

const repaired = Effect.fn(function* test() {
  const files = { "a.js": TWO, "b.js": FOUR, [SAVED.file]: NOT_A_DATABASE };
  const { lintProject } = yield* keptProject(files);
  yield* lintProject;
  const { run, seen } = yield* lintProject;
  deepStrictEqual({ ...seen, stderr: run.stderr }, { findings: 6, asked: 4, stderr: "" });
});

const laidOutAnew = Effect.fn(function* test() {
  const { cwd, lintProject } = yield* keptProject({ "a.js": TWO });
  yield* lintProject;
  yield* labelAnotherLayout(cwd);
  const second = yield* lintProject;
  const third = yield* lintProject;
  const kept = { findings: 2, asked: 4 };
  deepStrictEqual(
    { second: second.seen, third: third.seen, stderr: second.run.stderr },
    { second: kept, third: kept, stderr: "" },
  );
});

const usableAgain = Effect.fn(function* test() {
  const fs = yield* FileSystem.FileSystem;
  const files = { "a.js": TWO, [SAVED.folder]: "a file, not a folder" };
  const { cwd, lintProject } = yield* keptProject(files);
  yield* lintProject;
  yield* fs.remove(savedAnswersIn(cwd).folder);
  yield* lintProject;
  const { run, seen } = yield* lintProject;
  deepStrictEqual({ ...seen, stderr: run.stderr }, { findings: 2, asked: 4, stderr: "" });
});

const lockedDatabase = Effect.fn(function* test() {
  const { cwd, lintProject } = yield* keptProject({ "a.js": TWO });
  yield* lintProject;
  yield* writeFiles(cwd, { "a.js": THREE });
  const { run, seen } = yield* whileLocked(cwd, lintProject);
  deepStrictEqual(seen, { findings: 3, asked: 3 }, outputOf(run));
  assertInclude(run.stderr, NOT_SAVED);
});

layer(nodeServices, { excludeTestServices: true })("the file with the saved answers", (it) => {
  it.effect.each(OBSTACLES)("stops no rule when it $name", unusable);

  it.effect("is made anew when it is not a database", repaired);

  it.effect("is made anew when another version wrote it", laidOutAnew);

  it.effect("is used again when its folder can be made", usableAgain);

  it.effect("stops no rule when another program holds it", lockedDatabase);
});
