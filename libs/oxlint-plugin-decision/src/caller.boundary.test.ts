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
  { env: {}, context: "local" },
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

/** @hime5 oxlint-plugin-decision.test.caller.ssh */
const SSH = originAt("git@example.com:acme/app.git");

/** @hime5 oxlint-plugin-decision.test.caller.repositories */
const REPOSITORIES = [
  { name: "an ssh url", files: { "work/app/.git/config": SSH } },
  {
    name: "an https url",
    files: { "work/app/.git/config": originAt("https://example.com/acme/app.git") },
  },
  {
    name: "a url with a slash at its end",
    files: { "work/app/.git/config": originAt("https://example.com/acme/app.git/") },
  },
  {
    name: "a url with credentials",
    files: {
      "work/app/.git/config": originAt("https://user:secret@example.com/acme/app.git"),
    },
  },
  { name: "a path", files: { "work/app/.git/config": originAt("/acme/app.git") } },
  { name: "a folder above", files: { ".git/config": SSH } },
  {
    name: "a linked worktree",
    files: {
      "work/app/.git": "gitdir: ../../main/.git/worktrees/app\n",
      "main/.git/worktrees/app/commondir": "../..\n",
      "main/.git/config": SSH,
    },
  },
  {
    name: "a submodule",
    files: {
      "work/app/.git": "gitdir: ../../main/.git/modules/app\n",
      "main/.git/modules/app/config": SSH,
    },
  },
  {
    name: "a config with windows line ends",
    files: { "work/app/.git/config": Str.replaceAll("\n", "\r\n")(SSH) },
  },
] as const;

const saysWhichRepository = Effect.fn(function* test({ files }: (typeof REPOSITORIES)[number]) {
  const { metadata, printed } = yield* callerOf(files, {});
  deepStrictEqual(metadata, metadataWith({ repo: "acme/app" }), printed);
});

/** @hime5 oxlint-plugin-decision.test.caller.unnamed */
const UNNAMED = [
  { name: "no origin", files: { "work/app/.git/config": "[core]\n\tbare = false\n" } },
  { name: "no config", files: { "work/app/.git/HEAD": "ref: refs/heads/main\n" } },
  { name: "an origin without an owner", files: { "work/app/.git/config": originAt("app.git") } },
  {
    name: "an origin with credentials and no owner",
    files: { "work/app/.git/config": originAt("https://secret@example.com/app") },
  },
  {
    name: "an ssh origin without an owner",
    files: { "work/app/.git/config": originAt("git@example.com:app.git") },
  },
  {
    name: "an origin that is no valid url",
    files: { "work/app/.git/config": originAt("https://secret@exa mple/app") },
  },
] as const;

const saysItsOwnName = Effect.fn(function* test({ files }: (typeof UNNAMED)[number]) {
  const { metadata, printed } = yield* callerOf(files, {});
  deepStrictEqual(metadata, metadataWith({}), printed);
});

const prefersTheVariable = Effect.fn(function* test() {
  const files = { "work/app/.git/config": SSH };
  const { metadata, printed } = yield* callerOf(files, { GITHUB_REPOSITORY: "acme/site" });
  deepStrictEqual(metadata, metadataWith({ repo: "acme/site" }), printed);
});

layer(nodeServices, { excludeTestServices: true })("the gateway is told", (it) => {
  it.effect.each(PLACES)("that the run is in $context", saysWhereItRuns);

  it.effect.each(REPOSITORIES)("the repository from $name", saysWhichRepository);

  it.effect.each(UNNAMED)("the plugin's repository when git has $name", saysItsOwnName);

  it.effect("the repository in GITHUB_REPOSITORY before the one of git", prefersTheVariable);
});
