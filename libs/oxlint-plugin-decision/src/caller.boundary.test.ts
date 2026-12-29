import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { outputOf } from "@r_masseater/oxlint-trial/findings";
import { lint, makeFolder, pluginFiles } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, no } from "@r_masseater/oxlint-trial/replies";
import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Record as Rec, String as Str, pipe } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.caller.project */
const PROJECT = pipe(
  {
    ...pluginFiles({
      setup: { model: "cloudflare/@cf/cloudflare/clef-flash", rules: [LOG_RULE] },
    }),
    "a.js": "log(1);\n",
  },
  Rec.mapKeys((name) => `work/app/${name}`),
);

const callerOf = Effect.fn(function* callerOf(
  files: Readonly<Record<string, string>>,
  extra: Readonly<Record<string, string>>,
) {
  const { env, requests } = yield* fakeProvider(answering(no));
  const root = yield* makeFolder({ ...PROJECT, ...files });
  const run = yield* lint(`${root}/work/app`, { env: { ...env, ...extra } });
  const received = yield* requests;
  return {
    printed: outputOf(run),
    metadata: pipe(
      received,
      Arr.map(({ headers }) => headers["cf-aig-metadata"]),
    ),
  };
});

const metadataWith = (about: { readonly repo?: string; readonly context?: string }): unknown => [
  toJson({
    tool: "oxlint-plugin-decision",
    repo: "masseater/oxlint-plugin-decision",
    context: "local",
    ...about,
  }),
];

/** @hime5 oxlint-plugin-decision.test.caller.places */
const PLACES = [
  { env: { CLAUDECODE: "" }, context: "local" },
  { env: { CLAUDECODE: "1" }, context: "claude-code" },
  { env: { CLAUDECODE: "1", CLAUDE_CODE_REMOTE: "true" }, context: "claude-code-cloud" },
  {
    env: { CLAUDECODE: "1", CLAUDE_CODE_REMOTE: "true", GITHUB_ACTIONS: "true" },
    context: "github-actions",
  },
] as const;

const saysWhereItRuns = Effect.fn(function* test({ env, context }: (typeof PLACES)[number]) {
  const { metadata, printed } = yield* callerOf({}, env);
  deepStrictEqual(metadata, metadataWith({ context }), printed);
});

const originAt = (url: string): string =>
  `[core]\n\tbare = false\n[remote "upstream"]\n\turl = https://example.com/other/fork\n[remote "origin"]\n\tfetch = +refs/heads/*\n\turl = ${url}\n\turl = https://example.com/acme/mirror\n[branch "main"]\n\turl = nowhere\n`;

const gitFolder = (folder: string, config: string): Readonly<Record<string, string>> => ({
  [`${folder}/HEAD`]: "ref: refs/heads/main\n",
  [`${folder}/config`]: config,
  [`${folder}/objects/.keep`]: "",
  [`${folder}/refs/.keep`]: "",
});

const inTheApp = (config: string): Readonly<Record<string, string>> =>
  gitFolder("work/app/.git", config);

/** @hime5 oxlint-plugin-decision.test.caller.ssh */
const SSH = originAt("git@example.com:acme/app.git");

/** @hime5 oxlint-plugin-decision.test.caller.repositories */
const REPOSITORIES = [
  { name: "an ssh url", files: inTheApp(SSH) },
  { name: "an https url", files: inTheApp(originAt("https://example.com/acme/app.git")) },
  {
    name: "a url with a slash at its end",
    files: inTheApp(originAt("https://example.com/acme/app.git/")),
  },
  {
    name: "a url with a group above the owner",
    files: inTheApp(originAt("https://example.com/group/acme/app.git")),
  },
  {
    name: "a url with credentials",
    files: inTheApp(originAt("https://user:secret@example.com/acme/app.git")),
  },
  { name: "a path", files: inTheApp(originAt("/acme/app.git")) },
  { name: "a url in quotes", files: inTheApp(originAt('"https://example.com/acme/app.git"')) },
  {
    name: "a url before a comment",
    files: inTheApp(originAt("https://example.com/acme/app.git # the one to push to")),
  },
  {
    name: "a config in capitals",
    files: inTheApp('[REMOTE "origin"]\n\tURL = https://example.com/acme/app.git\n'),
  },
  {
    name: "a file that the config includes",
    files: {
      ...inTheApp("[include]\n\tpath = remotes\n"),
      "work/app/.git/remotes": SSH,
    },
  },
  { name: "a folder above", files: gitFolder(".git", SSH) },
  {
    name: "a linked worktree",
    files: {
      ...gitFolder("main/.git", SSH),
      "work/app/.git": "gitdir: ../../main/.git/worktrees/app\n",
      "main/.git/worktrees/app/HEAD": "ref: refs/heads/app\n",
      "main/.git/worktrees/app/commondir": "../..\n",
      "main/.git/worktrees/app/gitdir": "../../../../work/app/.git\n",
    },
  },
  {
    name: "a submodule",
    files: {
      ...gitFolder("main/.git/modules/app", SSH),
      "work/app/.git": "gitdir: ../../main/.git/modules/app\n",
    },
  },
  {
    name: "a config with windows line ends",
    files: inTheApp(Str.replaceAll("\n", "\r\n")(SSH)),
  },
] as const;

const saysWhichRepository = Effect.fn(function* test({ files }: (typeof REPOSITORIES)[number]) {
  const { metadata, printed } = yield* callerOf(files, {});
  deepStrictEqual(metadata, metadataWith({ repo: "acme/app" }), printed);
});

const ofAnotherUser = Effect.fn(function* test() {
  const { metadata, printed } = yield* callerOf(inTheApp(SSH), {
    GIT_TEST_ASSUME_DIFFERENT_OWNER: "1",
  });
  deepStrictEqual(metadata, metadataWith({ repo: "acme/app" }), printed);
});

/** @hime5 oxlint-plugin-decision.test.caller.unnamed */
const UNNAMED = [
  { name: "no origin", files: inTheApp("[core]\n\tbare = false\n") },
  { name: "no config", files: { "work/app/.git/HEAD": "ref: refs/heads/main\n" } },
  { name: "a config that is broken", files: inTheApp(`${SSH}[remote\n`) },
  { name: "an origin without an owner", files: inTheApp(originAt("app.git")) },
  {
    name: "an origin with credentials and no owner",
    files: inTheApp(originAt("https://secret@example.com/app")),
  },
  {
    name: "an ssh origin without an owner",
    files: inTheApp(originAt("git@example.com:app.git")),
  },
  {
    name: "an origin that is no valid url",
    files: inTheApp(originAt("https://secret@exa mple/app")),
  },
] as const;

const saysItsOwnName = Effect.fn(function* test({ files }: (typeof UNNAMED)[number]) {
  const { metadata, printed } = yield* callerOf(files, {});
  deepStrictEqual(metadata, metadataWith({}), printed);
});

const prefersTheVariable = Effect.fn(function* test() {
  const files = inTheApp(SSH);
  const { metadata, printed } = yield* callerOf(files, { GITHUB_REPOSITORY: "acme/site" });
  deepStrictEqual(metadata, metadataWith({ repo: "acme/site" }), printed);
});

const saysOtherLetters = Effect.fn(function* test() {
  const files = inTheApp(originAt("git@example.com:開発/ツール🐱.git"));
  const { metadata, printed } = yield* callerOf(files, {});
  deepStrictEqual(
    metadata,
    [
      String.raw`{"tool":"oxlint-plugin-decision","repo":"\u958b\u767a/\u30c4\u30fc\u30eb\ud83d\udc31","context":"local"}`,
    ],
    printed,
  );
});

layer(nodeServices, { excludeTestServices: true })("the gateway is told", (it) => {
  it.effect.each(PLACES)("that the run is in $context", saysWhereItRuns);

  it.effect.each(REPOSITORIES)("the repository from $name", saysWhichRepository);

  it.effect("the repository from a checkout of another user", ofAnotherUser);

  it.effect("the repository with letters outside ASCII as JSON escapes", saysOtherLetters);

  it.effect.each(UNNAMED)("the plugin's repository when git has $name", saysItsOwnName);

  it.effect("the repository in GITHUB_REPOSITORY before the one of git", prefersTheVariable);
});
