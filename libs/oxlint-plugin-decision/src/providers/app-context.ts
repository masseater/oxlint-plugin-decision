import { run } from "@r_masseater/node-repo/process";
import { withoutSuffix } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Cache,
  Config,
  Context,
  Effect,
  Layer,
  Option,
  Result,
  String as Str,
  pipe,
} from "effect";
import { Url } from "effect/http";
import type { ChildProcessSpawner } from "effect/process";

import { sourceLines } from "#/source-lines.ts";

/** @hime5 oxlint-plugin-decision.app-context.self */
const SELF = "masseater/oxlint-plugin-decision";

/** @hime5 oxlint-plugin-decision.app-context.git-suffix */
const GIT_SUFFIX = ".git";

/** @hime5 oxlint-plugin-decision.app-context.slug-parts */
const SLUG_PARTS = 2;

/** @hime5 oxlint-plugin-decision.app-context.ssh-host */
const SSH_HOST = /^[^/:]+:/u;

const isSet = (name: string): Effect.Effect<boolean> =>
  Config.option(Config.NonEmptyString(name)).pipe(
    Effect.map(Option.isSome),
    Effect.orElseSucceed(() => false),
  );

/** @hime5 oxlint-plugin-decision.app-context.run-context */
const contextOf = Effect.gen(function* contextOf() {
  if (yield* isSet("GITHUB_ACTIONS")) {
    return "github-actions";
  }
  if (yield* isSet("CLAUDE_CODE_REMOTE")) {
    return "claude-code-cloud";
  }
  if (yield* isSet("CLAUDECODE")) {
    return "claude-code";
  }
  return "local";
});

const repositoryPath = (url: string): string => {
  if (Str.includes("://")(url)) {
    return Url.fromString(url).pipe(
      Result.map(({ pathname }) => pathname),
      Result.getOrElse(() => ""),
    );
  }
  return Str.replace(SSH_HOST, "")(url);
};

const slugOf = (url: string): Option.Option<string> => {
  const parts = pipe(
    url,
    Str.trim,
    repositoryPath,
    withoutSuffix("/"),
    withoutSuffix(GIT_SUFFIX),
    Str.split("/"),
    Arr.filter(Str.isNonEmpty),
  );
  if (parts.length < SLUG_PARTS) {
    return Option.none();
  }
  return Option.some(pipe(Arr.takeRight(parts, SLUG_PARTS), Arr.join("/")));
};

/** @hime5 oxlint-plugin-decision.app-context.read-origin */
const READ_ORIGIN = ["-c", "safe.directory=*", "config", "--get-all", "remote.origin.url"];

const originOf = (
  cwd: string,
): Effect.Effect<Option.Option<string>, never, ChildProcessSpawner.ChildProcessSpawner> =>
  run("git", READ_ORIGIN, { cwd }).pipe(
    Effect.map((printed) => Option.some(Arr.headNonEmpty(sourceLines(printed)))),
    Effect.orElseSucceed(() => Option.none<string>()),
  );

const repoOf = Effect.fn(function* repoOf(cwd: string) {
  const fromActions = yield* Config.option(Config.NonEmptyString("GITHUB_REPOSITORY")).pipe(
    Effect.orElseSucceed(() => Option.none<string>()),
  );
  if (Option.isSome(fromActions)) {
    return fromActions;
  }
  const origin = yield* originOf(cwd);
  return origin.pipe(Option.flatMap(slugOf));
});

/** @hime5 oxlint-plugin-decision.app-context.app-context-type */
interface AppContext {
  readonly repo: string;
  readonly context: string;
}

const appContextIn = Effect.fn(function* appContextIn(cwd: string) {
  const context = yield* contextOf;
  const repo = yield* repoOf(cwd);
  return { repo: Option.getOrElse(repo, () => SELF), context } satisfies AppContext;
});

/** @hime5 oxlint-plugin-decision.app-context.remembered-folders */
const REMEMBERED_FOLDERS = 64;

export class AppContexts extends Context.Service<
  AppContexts,
  { readonly at: (cwd: string) => Effect.Effect<AppContext> }
>()("@r_masseater/oxlint-plugin-decision/providers/app-context/AppContexts") {}

/**
 * @hime5 oxlint-plugin-decision.app-context.app-contexts-layer
 * @internal
 */
export const appContextsLayer = Layer.effect(
  AppContexts,
  Effect.gen(function* make() {
    const services = yield* Effect.context<ChildProcessSpawner.ChildProcessSpawner>();
    const known = yield* Cache.make({
      capacity: REMEMBERED_FOLDERS,
      lookup: (cwd: string) => Effect.provideContext(appContextIn(cwd), services),
    });
    return { at: (cwd): Effect.Effect<AppContext> => Cache.get(known, cwd) };
  }),
);
