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

/** @hime5 oxlint-plugin-decision.app-context.self */
const SELF = "masseater/masseater.dev";

/** @hime5 oxlint-plugin-decision.app-context.git-suffix */
const GIT_SUFFIX = ".git";

/** @hime5 oxlint-plugin-decision.app-context.separators */
const ZERO = 0;

/** @hime5 oxlint-plugin-decision.app-context.step */
const ONE = 1;

/** @hime5 oxlint-plugin-decision.app-context.slug-parts */
const SLUG_PARTS = 2;

/** @hime5 oxlint-plugin-decision.app-context.gitdir */
const GITDIR_PREFIX = "gitdir:";

/** @hime5 oxlint-plugin-decision.app-context.origin-url */
const ORIGIN_SECTION = '[remote "origin"]';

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

const stripTrailingSlash = (raw: string): string => {
  if (Str.endsWith("/")(raw)) {
    return Str.slice(ZERO, raw.length - ONE)(raw);
  }
  return raw;
};

const stripGitSuffix = (raw: string): string => {
  const withoutSlash = stripTrailingSlash(raw);
  if (Str.endsWith(GIT_SUFFIX)(withoutSlash)) {
    return Str.slice(ZERO, withoutSlash.length - GIT_SUFFIX.length)(withoutSlash);
  }
  return withoutSlash;
};

const slugOf = (url: string): Option.Option<string> => {
  const parts = pipe(
    url,
    Str.trim,
    stripGitSuffix,
    Str.split("/"),
    Arr.flatMap(Str.split(":")),
    Arr.filter((part) => Str.isNonEmpty(part)),
  );
  if (parts.length < SLUG_PARTS) {
    return Option.none();
  }
  return Option.some(pipe(Arr.takeRight(parts, SLUG_PARTS), Arr.join("/")));
};

const gitDirValue = (text: string): Option.Option<string> =>
  pipe(
    Str.split(Str.replaceAll("\r\n", "\n")(text), "\n"),
    Arr.findFirst((line) => Str.startsWith(GITDIR_PREFIX)(line)),
    Option.map((line) => Str.trim(Str.slice(GITDIR_PREFIX.length)(line))),
    Option.filter(Str.isNonEmpty),
  );

const parseUrlAssignment = (line: string): Option.Option<string> =>
  pipe(
    Str.indexOf("=")(line),
    Option.filter((eqIndex) => Str.trim(Str.slice(ZERO, eqIndex)(line)) === "url"),
    Option.map((eqIndex) => Str.trim(Str.slice(eqIndex + ONE)(line))),
    Option.filter(Str.isNonEmpty),
  );

/** @hime5 oxlint-plugin-decision.app-context.origin-scan */
interface OriginScan {
  readonly inOrigin: boolean;
  readonly found: Option.Option<string>;
}

const stepOriginLine = (state: OriginScan, rawLine: string): OriginScan => {
  const line = Str.trim(rawLine);
  if (Str.startsWith("[")(line)) {
    return { inOrigin: line === ORIGIN_SECTION, found: state.found };
  }
  if (!state.inOrigin || Option.isSome(state.found)) {
    return state;
  }
  return { inOrigin: state.inOrigin, found: parseUrlAssignment(line) };
};

const originUrlIn = (config: string): Option.Option<string> => {
  let state: OriginScan = { inOrigin: false, found: Option.none() };
  for (const rawLine of Str.split(Str.replaceAll("\r\n", "\n")(config), "\n")) {
    state = stepOriginLine(state, rawLine);
  }
  return state.found;
};

const linkedGitDir = Effect.fn("linkedGitDir")(function* linkedGitDir(dir: string, dotGit: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const text = yield* fs.readFileString(dotGit);
  return Option.map(gitDirValue(text), (found) => path.resolve(dir, found));
});

/**
 * @hime5 oxlint-plugin-decision.app-context.app-services
 * @internal
 */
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

/** @hime5 oxlint-plugin-decision.app-context.remote-slug */
const remoteSlug = Effect.gen(function* remoteSlug() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const gitDir = yield* gitDirFrom(path.resolve("."));
  if (Option.isNone(gitDir)) {
    return Option.none<string>();
  }
  const commonDir = yield* commonDirOf(gitDir.value);
  const config = yield* fs.readFileString(path.join(commonDir, "config"));
  return Option.flatMap(originUrlIn(config), slugOf);
}).pipe(Effect.orElseSucceed(() => Option.none<string>()));

/** @hime5 oxlint-plugin-decision.app-context.repo */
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
 * @hime5 oxlint-plugin-decision.app-context.app-context-type
 * @internal
 */
export interface AppContext {
  readonly repo: string;
  readonly context: string;
}

/**
 * @hime5 oxlint-plugin-decision.app-context.app-context
 * @internal
 */
export const appContext: Effect.Effect<AppContext, never, AppServices> = Effect.gen(
  function* app() {
    const context = yield* contextOf;
    const repo = yield* repoOf;
    return { repo: Option.getOrElse(repo, () => SELF), context };
  },
);
