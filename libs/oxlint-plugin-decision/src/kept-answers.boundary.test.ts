import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual } from "@effect/vitest/utils";
import { outputOf, placesIn } from "@r_masseater/oxlint-trial/findings";
import { lint, makeProject, writeFiles } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, inTurn, yesIf } from "@r_masseater/oxlint-trial/replies";
import {
  refuseSharedMemory,
  savedAnswersIn,
  whileLocked,
} from "@r_masseater/oxlint-trial/saved-answers";
import { Array as Arr, Effect, FileSystem, Latch, String as Str, pipe } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

type Replier = ReturnType<typeof answering>;

/** @hime5 oxlint-plugin-decision.test.kept-answers.setup */
const SETUP = { timeoutMs: 60_000, rules: [LOG_RULE] };

/** @hime5 oxlint-plugin-decision.test.kept-answers.two-logs */
const TWO_LOGS = "log(1);\nlog(2);\n";

/** @hime5 oxlint-plugin-decision.test.kept-answers.three-logs */
const THREE_LOGS = `${TWO_LOGS}log(3);\n`;

/** @hime5 oxlint-plugin-decision.test.kept-answers.four-logs */
const FOUR_LOGS = `${THREE_LOGS}log(4);\n`;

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
  const { cwd, lintProject } = yield* keptProject({ "a.js": FOUR_LOGS });
  const first = yield* lintProject;
  yield* writeFiles(cwd, { "a.js": `log(0);\n${FOUR_LOGS}`, "b.js": THREE_LOGS });
  const second = yield* lintProject;
  deepStrictEqual(
    { first: first.seen, second: second.seen },
    { first: { findings: 4, asked: 4 }, second: { findings: 8, asked: 5 } },
  );
});

const movedLines = Effect.fn(function* test() {
  const context = { scope: "lines", before: 1, after: 1 };
  const source = "open();\nlog(1);\nclose();\n";
  const setup = { ...SETUP, rules: [{ ...LOG_RULE, context }] };
  const { cwd, lintProject } = yield* keptProject({ "a.js": source }, findsLogs, setup);
  const first = yield* lintProject;
  yield* writeFiles(cwd, { "a.js": `start;\n${source}` });
  const second = yield* lintProject;
  deepStrictEqual(
    { first: first.seen, second: second.seen },
    { first: { findings: 1, asked: 3 }, second: { findings: 1, asked: 4 } },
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
    { "a.js": TWO_LOGS, "b.js": THREE_LOGS, "c.js": FOUR_LOGS },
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

/** @hime5 oxlint-plugin-decision.test.kept-answers.thousands */
const THOUSANDS = 8000;

const thousandsAtOnce = Effect.fn(function* test() {
  const statements = Arr.makeBy(THOUSANDS, (row) => `log(${String(row)});`);
  const { lintProject } = yield* keptProject(
    { "a.js": pipe(statements, Arr.join("\n")) },
    findsLogs,
    { ...SETUP, model: "cloudflare/@cf/cloudflare/clef-flash" },
  );
  const { run, seen } = yield* lintProject;
  deepStrictEqual(seen, { findings: THOUSANDS, asked: THOUSANDS }, run.stderr);
});

const lateAnswer = Effect.fn(function* test() {
  const { lintProject } = yield* keptProject(
    { "a.js": "log(1);\n", "b.js": "log(2);\n" },
    (received) => Effect.delay(findsLogs(received), "7500 millis"),
    { ...SETUP, timeoutMs: 5000 },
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

  it.effect("is used when code moves together with the lines around it", movedLines);

  it.effect("is asked for once when a file repeats the code", repeatedCalls);

  it.effect("is asked for once by runs that work at the same time", parallelRuns);

  it.effect("costs no other answer its time when thousands come at once", thousandsAtOnce);

  it.effect("is kept when it comes after the time of its file", lateAnswer);
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.not-saved */
const NOT_SAVED = "answers are not saved";

/** @hime5 oxlint-plugin-decision.test.kept-answers.saved */
const SAVED = savedAnswersIn(".");

const withoutFolder = Effect.fn(function* test() {
  const files = { "a.js": TWO_LOGS, "b.js": FOUR_LOGS, [SAVED.folder]: "a file, not a folder" };
  const { lintProject } = yield* keptProject(files);
  const { run, seen } = yield* lintProject;
  deepStrictEqual(seen, { findings: 6, asked: 4 }, outputOf(run));
  assertInclude(run.stderr, NOT_SAVED);
});

const repaired = Effect.fn(function* test() {
  const files = { "a.js": TWO_LOGS, "b.js": FOUR_LOGS, [SAVED.file]: "not a database" };
  const { lintProject } = yield* keptProject(files);
  const first = yield* lintProject;
  const second = yield* lintProject;
  const seen = { findings: 6, asked: 4 };
  deepStrictEqual(
    { first: first.seen, second: second.seen, stderr: `${first.run.stderr}${second.run.stderr}` },
    { first: seen, second: seen, stderr: "" },
  );
});

const beyondRepair = Effect.fn(function* test() {
  const files = {
    "a.js": TWO_LOGS,
    "b.js": FOUR_LOGS,
    [SAVED.file]: "not a database",
    [`${SAVED.folder}/repair.lock/file`]: "a folder, not a lock",
  };
  const { lintProject } = yield* keptProject(files);
  const { run, seen } = yield* lintProject;
  deepStrictEqual(seen, { findings: 6, asked: 4 }, outputOf(run));
  assertInclude(run.stderr, `${NOT_SAVED} in `);
  assertInclude(run.stderr, "repair.lock");
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.junk */
const JUNK = { byte: 255, afterHeader: 100 };

const damagePages = Effect.fn(function* damagePages(cwd: string) {
  const fs = yield* FileSystem.FileSystem;
  const { file } = savedAnswersIn(cwd);
  const bytes = yield* fs.readFile(file);
  yield* fs.writeFile(file, bytes.fill(JUNK.byte, JUNK.afterHeader));
});

const nextToAnother = Effect.fn(function* test() {
  const fs = yield* FileSystem.FileSystem;
  const another = `${SAVED.folder}/answers.db`;
  const written = "the answers of another version";
  const { cwd, lintProject } = yield* keptProject({ "a.js": TWO_LOGS, [another]: written });
  const first = yield* lintProject;
  const second = yield* lintProject;
  const left = yield* fs.readFileString(`${cwd}/${another}`);
  const seen = { findings: 2, asked: 2 };
  deepStrictEqual(
    { first: first.seen, second: second.seen, left },
    { first: seen, second: seen, left: written },
  );
});

const laidOutAnew = Effect.fn(function* test() {
  const { cwd, lintProject } = yield* keptProject({ "a.js": TWO_LOGS });
  yield* lintProject;
  yield* damagePages(cwd);
  const second = yield* lintProject;
  const third = yield* lintProject;
  const kept = { findings: 2, asked: 4 };
  deepStrictEqual(
    { second: second.seen, third: third.seen, stderr: second.run.stderr },
    { second: kept, third: kept, stderr: "" },
  );
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.twice */
const TWICE = { findings: 2, asked: 4 };

const keptWithoutMemory = Effect.fn(function* test() {
  const fs = yield* FileSystem.FileSystem;
  const { cwd, lintProject } = yield* keptProject({ "a.js": TWO_LOGS });
  yield* lintProject;
  const memory = yield* refuseSharedMemory(cwd);
  const refused = yield* lintProject;
  yield* fs.remove(memory);
  const { seen } = yield* lintProject;
  deepStrictEqual({ refused: refused.seen, seen }, { refused: TWICE, seen: TWICE });
  assertInclude(refused.run.stderr, NOT_SAVED);
});

const usableAgain = Effect.fn(function* test() {
  const fs = yield* FileSystem.FileSystem;
  const files = { "a.js": TWO_LOGS, [SAVED.folder]: "a file, not a folder" };
  const { cwd, lintProject } = yield* keptProject(files);
  yield* lintProject;
  yield* fs.remove(savedAnswersIn(cwd).folder);
  yield* lintProject;
  const { run, seen } = yield* lintProject;
  deepStrictEqual({ ...seen, stderr: run.stderr }, { findings: 2, asked: 4, stderr: "" });
});

const lockedDatabase = Effect.fn(function* test() {
  const { cwd, lintProject } = yield* keptProject({ "a.js": TWO_LOGS });
  yield* lintProject;
  yield* writeFiles(cwd, { "a.js": THREE_LOGS });
  const { run, seen } = yield* whileLocked(cwd, lintProject);
  deepStrictEqual(seen, { findings: 3, asked: 3 }, outputOf(run));
  assertInclude(run.stderr, NOT_SAVED);
  assertInclude(run.stderr, "database is locked");
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.held-until-last */
const heldUntilLast = Effect.gen(function* heldUntilLast() {
  const lastAsked = yield* Latch.make();
  const released = yield* Latch.make();
  const last: Replier = (received) =>
    Effect.andThen(lastAsked.open, Effect.andThen(released.await, findsLogs(received)));
  const reply = yield* inTurn([findsLogs, findsLogs], last);
  const hold = Effect.fn(function* hold(cwd: string) {
    const held = yield* Latch.make();
    const lock = whileLocked(cwd, Effect.andThen(held.open, lastAsked.await));
    yield* lock.pipe(Effect.andThen(released.open), Effect.forkScoped);
    yield* held.await;
  });
  return { reply, hold };
});

const savedAtTheEnd = Effect.fn(function* test() {
  const { reply, hold } = yield* heldUntilLast;
  const { cwd, lintProject } = yield* keptProject({ "a.js": "log(1);\n" }, reply);
  yield* lintProject;
  yield* writeFiles(cwd, { "b.js": "log(2);\n", "c.js": "log(3);\n" });
  yield* hold(cwd);
  const second = yield* lintProject;
  const third = yield* lintProject;
  const seen = { findings: 3, asked: 3 };
  deepStrictEqual({ second: second.seen, third: third.seen }, { second: seen, third: seen });
  assertInclude(second.run.stderr, NOT_SAVED);
});

/** @hime5 oxlint-plugin-decision.test.kept-answers.lock-once-asked */
const lockOnceAsked = Effect.gen(function* lockOnceAsked() {
  const wasAsked = yield* Latch.make();
  const held = yield* Latch.make();
  const reply: Replier = (received) =>
    Effect.andThen(wasAsked.open, Effect.andThen(held.await, findsLogs(received)));
  const hold = Effect.fn(function* hold(cwd: string) {
    const lock = whileLocked(cwd, Effect.andThen(held.open, Effect.never));
    yield* wasAsked.await.pipe(Effect.andThen(lock), Effect.forkScoped);
  });
  return { reply, hold };
});

const lockedWhenAnswered = Effect.fn(function* test() {
  const { reply, hold } = yield* lockOnceAsked;
  const setup = { ...SETUP, timeoutMs: 900 };
  const { cwd, lintProject } = yield* keptProject({ "a.js": "log(1);\n" }, reply, setup);
  yield* hold(cwd);
  const { run, seen } = yield* lintProject;
  deepStrictEqual(seen, { findings: 1, asked: 1 }, outputOf(run));
  assertInclude(run.stderr, NOT_SAVED);
});

layer(nodeServices, { excludeTestServices: true })("the file with the saved answers", (it) => {
  it.effect("stops no rule when it has no folder to be in", withoutFolder);

  it.effect("is made anew when it is not a database", repaired);

  it.effect("stops no rule when it is not a database and cannot be repaired", beyondRepair);

  it.effect("is made anew when its pages are damaged", laidOutAnew);

  it.effect("leaves the file of another version as it is", nextToAnother);

  it.effect("keeps its answers when SQLite cannot share memory for a while", keptWithoutMemory);

  it.effect("is used again when its folder can be made", usableAgain);

  it.effect("stops no rule when another program holds it", lockedDatabase);

  it.effect("holds up no answer when another program holds it", lockedWhenAnswered);

  it.effect("gets the answers at the end when it is free by then", savedAtTheEnd);
});
