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

/**
 * Repository slug reported when neither GitHub Actions nor a git remote names one.
 * @hime5 oxlint-plugin-decision.app-context.self
 */
const SELF = "masseater/masseater.dev";

/**
 * Matches the trailing .git of a remote URL so it can be dropped before taking the owner and name.
 * @hime5 oxlint-plugin-decision.app-context.git-suffix
 */
const GIT_SUFFIX = /\.git\/?$/u;

/**
 * Splits a remote URL at slashes and colons, covering both HTTPS and SSH forms.
 * @hime5 oxlint-plugin-decision.app-context.separators
 */
const SEPARATORS = /[/:]/u;

/**
 * Count of trailing URL segments that form the owner and name of a repository.
 * @hime5 oxlint-plugin-decision.app-context.slug-parts
 */
const SLUG_PARTS = 2;

/**
 * Matches the gitdir line of a .git file that points a worktree at its real git directory.
 * @hime5 oxlint-plugin-decision.app-context.gitdir
 */
const GITDIR = /^gitdir:\s*(?<dir>.+)$/mu;

/**
 * Matches the url of the origin remote in a git config file.
 * @hime5 oxlint-plugin-decision.app-context.origin-url
 */
const ORIGIN_URL = /\[remote "origin"\][^[]*?\burl\s*=\s*(?<url>\S+)/u;

/** Tells whether an environment variable holds a non-empty value. */
const isSet = (name: string): Effect.Effect<boolean> =>
  Config.option(Config.NonEmptyString(name)).pipe(
    Effect.map(Option.isSome),
    Effect.orElseSucceed(() => false),
  );

/**
 * Names where the linter runs, from the environment: GitHub Actions, Claude Code in the cloud,
 * Claude Code locally, or a plain local shell.
 * @hime5 oxlint-plugin-decision.app-context.run-context
 */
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

/** Turns a git remote URL into an owner and name slug, if it has enough segments. */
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

/**
 * Follows the gitdir pointer of a .git file, as worktrees and submodules use, to the real git
 * directory.
 */
const linkedGitDir = Effect.fn("linkedGitDir")(function* linkedGitDir(dir: string, dotGit: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const text = yield* fs.readFileString(dotGit);
  return Str.match(GITDIR)(text).pipe(
    Option.flatMap(groupOf("dir")),
    Option.map((found) => path.resolve(dir, Str.trim(found))),
  );
});

/**
 * Platform services needed to find the repository the linter runs in.
 * @internal
 */
export type AppServices = FileSystem.FileSystem | Path.Path;

/** Finds the git directory of a given directory, whether .git is a folder or a pointer file. */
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

/** Walks up from a directory to the nearest enclosing git directory. */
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

/**
 * Resolves a worktree's git directory to the shared one that holds the config, or keeps it when
 * there is none.
 */
const commonDirOf = Effect.fn("commonDirOf")(function* commonDirOf(gitDir: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const common = yield* fs.readFileString(path.join(gitDir, "commondir")).pipe(Effect.option);
  return Option.match(common, {
    onNone: () => gitDir,
    onSome: (relative) => path.resolve(gitDir, Str.trim(relative)),
  });
});

/**
 * Owner and name of the repository read from the origin remote of the enclosing git checkout, or
 * nothing when it cannot be read.
 * @hime5 oxlint-plugin-decision.app-context.remote-slug
 */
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

/**
 * Repository being linted, taken from GITHUB_REPOSITORY in Actions and otherwise from the origin
 * remote.
 * @hime5 oxlint-plugin-decision.app-context.repo
 */
const repoOf = Effect.gen(function* repoOf() {
  const fromActions = yield* Config.option(Config.NonEmptyString("GITHUB_REPOSITORY")).pipe(
    Effect.orElseSucceed(() => Option.none<string>()),
  );
  if (Option.isSome(fromActions)) {
    return fromActions;
  }
  return yield* remoteSlug;
});

/**
 * Attribution attached to decision requests: which repository is linted and where the linter runs.
 * @internal
 */
export interface AppContext {
  readonly repo: string;
  readonly context: string;
}

/**
 * Attribution for decision requests, falling back to the masseater.dev slug when no repository can
 * be found.
 * @internal
 * @hime5 oxlint-plugin-decision.app-context.app-context
 */
export const appContext: Effect.Effect<AppContext, never, AppServices> = Effect.gen(
  function* app() {
    const context = yield* contextOf;
    const repo = yield* repoOf;
    return { repo: Option.getOrElse(repo, () => SELF), context };
  },
);
