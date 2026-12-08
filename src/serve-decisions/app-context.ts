import { groupOf } from "@r_masseater/node-repo/text";
import {
  Array as Arr,
  Config,
  Effect,
  FileSystem,
  Option,
  Path,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect/PlatformError";

/** @hime5 oxlint-plugin-decision.app-context.self Repository slug reported when neither GitHub Actions nor a git remote names one. */
const SELF = "masseater/masseater.dev";

/** @hime5 oxlint-plugin-decision.app-context.git-suffix Matches the trailing .git of a remote URL so it can be dropped before taking the owner and name. */
const GIT_SUFFIX = /\.git\/?$/u;

/** @hime5 oxlint-plugin-decision.app-context.separators Splits a remote URL at slashes and colons, covering both HTTPS and SSH forms. */
const SEPARATORS = /[/:]/u;

/** @hime5 oxlint-plugin-decision.app-context.slug-parts Count of trailing URL segments that form the owner and name of a repository. */
const SLUG_PARTS = 2;

/** @hime5 oxlint-plugin-decision.app-context.gitdir Matches the gitdir line of a .git file that points a worktree at its real git directory. */
const GITDIR = /^gitdir:\s*(?<dir>.+)$/mu;

/** @hime5 oxlint-plugin-decision.app-context.origin-url Matches the url of the origin remote in a git config file. */
const ORIGIN_URL = /\[remote "origin"\][^[]*?\burl\s*=\s*(?<url>\S+)/u;

const isSet = (name: string): Effect.Effect<boolean> =>
  Config.option(Config.NonEmptyString(name)).pipe(
    Effect.map(Option.isSome),
    Effect.orElseSucceed(() => false),
  );

/** @hime5 oxlint-plugin-decision.app-context.run-context Names where the linter runs, from the environment: GitHub Actions, Claude Code in the cloud, Claude Code locally, or a plain local shell. */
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

const slugOf = (url: string): Option.Option<string> => {
  const parts = pipe(
    url,
    Str.trim,
    Str.replace(GIT_SUFFIX, ""),
    Str.split(SEPARATORS),
    Arr.filter((part) => Str.isNonEmpty(part)),
  );
  if (parts.length < SLUG_PARTS) {
    return Option.none();
  }
  return Option.some(pipe(Arr.takeRight(parts, SLUG_PARTS), Arr.join("/")));
};

const linkedGitDir = Effect.fn("linkedGitDir")(function* linkedGitDir(dir: string, dotGit: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const text = yield* fs.readFileString(dotGit);
  return Str.match(GITDIR)(text).pipe(
    Option.flatMap(groupOf("dir")),
    Option.map((found) => path.resolve(dir, Str.trim(found))),
  );
});

/** @internal */
export type AppServices = FileSystem.FileSystem | Path.Path;

const gitDirAt = Effect.fn("gitDirAt")(function* gitDirAt(dir: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dotGit = path.join(dir, ".git");
  const info = yield* fs.stat(dotGit).pipe(Effect.option);
  if (Option.isNone(info)) {
    return Option.none<string>();
  }
  if (info.value.type === "Directory") {
    return Option.some(dotGit);
  }
  return yield* linkedGitDir(dir, dotGit);
});

const gitDirFrom = (
  dir: string,
): Effect.Effect<Option.Option<string>, PlatformError, AppServices> =>
  Effect.gen(function* walk() {
    const path = yield* Path.Path;
    const here = yield* gitDirAt(dir);
    const parent = path.dirname(dir);
    if (Option.isSome(here) || parent === dir) {
      return here;
    }
    return yield* gitDirFrom(parent);
  });

const commonDirOf = Effect.fn("commonDirOf")(function* commonDirOf(gitDir: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const common = yield* fs.readFileString(path.join(gitDir, "commondir")).pipe(Effect.option);
  return Option.match(common, {
    onNone: () => gitDir,
    onSome: (relative) => path.resolve(gitDir, Str.trim(relative)),
  });
});

/** @hime5 oxlint-plugin-decision.app-context.remote-slug Owner and name of the repository read from the origin remote of the enclosing git checkout, or nothing when it cannot be read. */
const remoteSlug = Effect.gen(function* remoteSlug() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const gitDir = yield* gitDirFrom(path.resolve("."));
  if (Option.isNone(gitDir)) {
    return Option.none<string>();
  }
  const commonDir = yield* commonDirOf(gitDir.value);
  const config = yield* fs.readFileString(path.join(commonDir, "config"));
  return Str.match(ORIGIN_URL)(config).pipe(Option.flatMap(groupOf("url")), Option.flatMap(slugOf));
}).pipe(Effect.orElseSucceed(() => Option.none<string>()));

/** @hime5 oxlint-plugin-decision.app-context.repo Repository being linted, taken from GITHUB_REPOSITORY in Actions and otherwise from the origin remote. */
const repoOf = Effect.gen(function* repoOf() {
  const fromActions = yield* Config.option(Config.NonEmptyString("GITHUB_REPOSITORY")).pipe(
    Effect.orElseSucceed(() => Option.none<string>()),
  );
  if (Option.isSome(fromActions)) {
    return fromActions;
  }
  return yield* remoteSlug;
});

/** @internal */
export interface AppContext {
  readonly repo: string;
  readonly context: string;
}

/** @hime5 oxlint-plugin-decision.app-context.app-context Attribution for decision requests, falling back to the masseater.dev slug when no repository can be found. @internal */
export const appContext: Effect.Effect<AppContext, never, AppServices> = Effect.gen(
  function* app() {
    const context = yield* contextOf;
    const repo = yield* repoOf;
    return { repo: Option.getOrElse(repo, () => SELF), context };
  },
);
