import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual } from "@effect/vitest/utils";
import { startEditor } from "@r_masseater/oxlint-trial/editor";
import { lint, makeProject } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import {
  answering,
  droppingConnection,
  inTurn,
  replying,
  yes,
} from "@r_masseater/oxlint-trial/replies";
import { savedAnswersIn } from "@r_masseater/oxlint-trial/saved-answers";
import { Array as Arr, Effect, FileSystem, Record as Rec, pipe } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

type Replier = ReturnType<typeof answering>;

/** @hime5 oxlint-plugin-decision.test.editor.report */
const REPORT = "[logs] typesafe/jev-latest answered yes (0.95 >= 0.90): Does this call log?";

const saysYes = answering(yes);

const editorWith = Effect.fn(function* editorWith(
  reply: Replier,
  {
    files = {},
    setup = {},
    variables = {},
  }: {
    readonly files?: Readonly<Record<string, string>>;
    readonly setup?: object;
    readonly variables?: object;
  } = {},
) {
  const fs = yield* FileSystem.FileSystem;
  const { env, asked, requests } = yield* fakeProvider(reply);
  const project = yield* makeProject({ files, setup: { ...setup, rules: [LOG_RULE] } });
  const cwd = yield* fs.makeTempDirectoryScoped();
  const editor = yield* startEditor({ project, cwd, env: { ...env, ...variables } });
  return {
    ...editor,
    project,
    cwd,
    env,
    requests,
    asked: asked.pipe(Effect.map(({ length }) => length)),
  };
});

const inTheProject = Effect.fn(function* test() {
  const fs = yield* FileSystem.FileSystem;
  const { open, project, cwd } = yield* editorWith(saysYes);
  const reports = yield* open("a.js", 'log("日本語 😀");\n');
  const isSaved = yield* fs.exists(savedAnswersIn(project).file);
  const left = yield* fs.readDirectory(cwd);
  deepStrictEqual({ reports, isSaved, left }, { reports: [REPORT], isSaved: true, left: [] });
});

/** @hime5 oxlint-plugin-decision.test.editor.cloned */
const CLONED = {
  ".git/HEAD": "ref: refs/heads/main\n",
  ".git/config": '[remote "origin"]\n\turl = https://example.com/acme/app.git\n',
  ".git/objects/.keep": "",
  ".git/refs/.keep": "",
};

const namesTheRepository = Effect.fn(function* test() {
  const setup = { model: "cloudflare/@cf/cloudflare/clef-flash" };
  const { open, requests } = yield* editorWith(saysYes, { files: CLONED, setup });
  yield* open("a.js", "log(1);\n");
  const received = yield* requests;
  const [told] = pipe(
    received,
    Arr.map(({ headers }) => headers["cf-aig-metadata"]),
  );
  assertInclude(told, '"repo":"acme/app"');
});

/** @hime5 oxlint-plugin-decision.test.editor.deleted */
const DELETED = [
  { name: "the file with the answers", at: savedAnswersIn(".").file },
  { name: "node_modules", at: "node_modules" },
] as const;

const askedAnew = Effect.fn(function* test({ at }: (typeof DELETED)[number]) {
  const fs = yield* FileSystem.FileSystem;
  const { open, project, asked } = yield* editorWith(saysYes);
  const opened = Effect.fnUntraced(function* opened(file: string) {
    const reports = yield* open(file, "log(1);\n");
    const isSaved = yield* fs.exists(savedAnswersIn(project).file);
    return { reports, isSaved, asked: yield* asked };
  });
  const before = [yield* opened("a.js"), yield* opened("b.js")];
  yield* fs.remove(`${project}/${at}`, { recursive: true });
  const after = [yield* opened("c.js"), yield* opened("d.js")];
  const once = { reports: [REPORT], isSaved: true, asked: 1 };
  const twice = { ...once, asked: 2 };
  deepStrictEqual({ before, after }, { before: [once, once], after: [twice, twice] });
});

const savesInTheNewFile = Effect.fn(function* test({ at }: (typeof DELETED)[number]) {
  const fs = yield* FileSystem.FileSystem;
  const { open, project, env, asked } = yield* editorWith(saysYes);
  const lintInATerminal = Effect.fnUntraced(function* lintInATerminal(code: string) {
    yield* fs.writeFileString(`${project}/terminal.js`, code);
    yield* lint(project, { env });
    return yield* asked;
  });
  yield* open("a.js", "log(1);\n");
  yield* fs.remove(`${project}/${at}`, { recursive: true });
  const afterDeletion = yield* lintInATerminal("log(1);\n");
  const onceSaved = yield* lintInATerminal("log(1);\n");
  yield* open("b.js", "log(2);\n");
  const afterTheEditor = yield* lintInATerminal("log(2);\n");
  deepStrictEqual(
    { afterDeletion, onceSaved, afterTheEditor },
    { afterDeletion: 2, onceSaved: 2, afterTheEditor: 3 },
  );
});

/** @hime5 oxlint-plugin-decision.test.editor.too-many */
const TOO_MANY = 400_000;

const overflows: Replier = (received) => {
  const answers = pipe(
    Arr.makeBy(TOO_MANY, (index) => [`s${String(index)}`, yes()] as const),
    Rec.fromEntries,
  );
  return Effect.delay(replying({ json: { answers } })(received), "6500 millis");
};

const afterTheWorkerDies = Effect.fn(function* test() {
  const reply = yield* inTurn([saysYes, overflows], saysYes);
  const { open } = yield* editorWith(reply, {
    setup: { timeoutMs: 5000 },
    variables: { NODE_OPTIONS: "--max-old-space-size=100" },
  });
  const first = yield* open("a.js", "log(1);\n");
  const late = yield* open("b.js", "log(2);\n");
  yield* Effect.sleep("9 seconds");
  const next = yield* open("c.js", "log(3);\n");
  deepStrictEqual({ first, late, next }, { first: [REPORT], late: [], next: [REPORT] });
});

const answeredLate = Effect.fn(function* test() {
  const reply = yield* inTurn(
    [(received): ReturnType<Replier> => Effect.delay(saysYes(received), "6500 millis")],
    () => Effect.never,
  );
  const { open, asked } = yield* editorWith(reply, { setup: { timeoutMs: 5000 } });
  const late = yield* open("a.js", "log(1);\n");
  const next = yield* open("b.js", "log(1);\nlog(2);\n");
  deepStrictEqual({ late, next, asked: yield* asked }, { late: [], next: [REPORT], asked: 3 });
});

/** @hime5 oxlint-plugin-decision.test.editor.shifting-clock */
const SHIFTING_CLOCK = `
import { readFileSync } from "node:fs";
const now = Date.now;
Date.now = () => now() + Number(readFileSync(process.env.CLOCK_SHIFT, "utf8"));
`;

const editorWithClock = Effect.fnUntraced(function* editorWithClock(reply: Replier) {
  const fs = yield* FileSystem.FileSystem;
  const shift = yield* fs.makeTempFileScoped();
  const script = encodeURIComponent(SHIFTING_CLOCK);
  const { open, asked } = yield* editorWith(reply, {
    setup: { timeoutMs: 5000 },
    variables: { CLOCK_SHIFT: shift, NODE_OPTIONS: `--import=data:text/javascript,${script}` },
  });
  return Effect.fnUntraced(function* isAskedAbout(file: string, shiftMs: number) {
    yield* fs.writeFileString(shift, String(shiftMs));
    const before = yield* asked;
    yield* open(file, `log("${file}");\n`);
    return (yield* asked) > before;
  });
});

/** @hime5 oxlint-plugin-decision.test.editor.opened-at */
interface OpenedAt {
  readonly shiftMs: number;
  readonly isAsked: boolean;
}

/** @hime5 oxlint-plugin-decision.test.editor.rest */
interface ModelRest {
  readonly name: string;
  readonly reply: Replier;
  readonly files: readonly OpenedAt[];
}

/** @hime5 oxlint-plugin-decision.test.editor.rests */
const RESTS: readonly ModelRest[] = [
  {
    name: "for a minute when its provider cannot be reached",
    reply: droppingConnection,
    files: [
      { shiftMs: 0, isAsked: true },
      { shiftMs: 0, isAsked: true },
      { shiftMs: 30_000, isAsked: false },
      { shiftMs: 60_000, isAsked: true },
    ],
  },
  {
    name: "for ten minutes when it does not answer",
    reply: () => Effect.never,
    files: [
      { shiftMs: 0, isAsked: true },
      { shiftMs: 0, isAsked: true },
      { shiftMs: 300_000, isAsked: false },
      { shiftMs: 600_000, isAsked: true },
    ],
  },
  {
    name: "for no longer than its provider names, however often it does",
    reply: replying({ status: 429, json: {}, headers: { "retry-after": "30" } }),
    files: [
      { shiftMs: 0, isAsked: true },
      { shiftMs: 40_000, isAsked: true },
      { shiftMs: 80_000, isAsked: true },
      { shiftMs: 90_000, isAsked: false },
    ],
  },
];

const restsFor = Effect.fn(function* test({ reply, files }: ModelRest) {
  const isAskedAbout = yield* editorWithClock(reply);
  const seen = yield* pipe(
    files,
    Arr.map(({ shiftMs }, index) => isAskedAbout(`file-${String(index)}.js`, shiftMs)),
    (opened) => Effect.all(opened, { concurrency: 1 }),
  );
  deepStrictEqual(
    seen,
    pipe(
      files,
      Arr.map(({ isAsked }) => isAsked),
    ),
  );
});

layer(nodeServices, { excludeTestServices: true })("in an editor", (it) => {
  it.effect("answers are saved in the project of the open file", inTheProject);

  it.effect("the gateway is told the repository of the open file", namesTheRepository);

  it.effect.each(DELETED)("answers are asked for and saved anew once $name is deleted", askedAnew);

  it.effect.each(DELETED)(
    "answers are saved for the terminal that is the first to run once $name is deleted",
    savesInTheNewFile,
  );

  it.effect("an answer that came late is used in the file linted meanwhile", answeredLate);

  it.effect("the next file is answered after the worker ran out of memory", afterTheWorkerDies);

  it.effect.each(RESTS)("a model is asked nothing $name", restsFor);
});
