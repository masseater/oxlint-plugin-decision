import { afterPrefix, withoutSuffix } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Cache,
  Config,
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Result,
  String as Str,
  pipe,
} from "effect";
import { Url } from "effect/http";
import type { PlatformError } from "effect/PlatformError";

import { sourceLines } from "#/source-lines.ts";

/** @hime5 oxlint-plugin-decision.app-context.self */
const SELF = "masseater/oxlint-plugin-decision";

/** @hime5 oxlint-plugin-decision.app-context.dot-git */
const DOT_GIT = ".git";

/** @hime5 oxlint-plugin-decision.app-context.slug-parts */
const SLUG_PARTS = 2;

/** @hime5 oxlint-plugin-decision.app-context.ssh-host */
const SSH_HOST = /^[^/:]+:/u;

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
    withoutSuffix(DOT_GIT),
    Str.split("/"),
    Arr.filter(Str.isNonEmpty),
  );
  if (parts.length < SLUG_PARTS) {
    return Option.none();
  }
  return Option.some(pipe(Arr.takeRight(parts, SLUG_PARTS), Arr.join("/")));
};

const gitDirValue = (text: string): Option.Option<string> =>
  pipe(
    sourceLines(text),
    Arr.map(afterPrefix(GITDIR_PREFIX)),
    Option.firstSomeOf,
    Option.map(Str.trim),
    Option.filter(Str.isNonEmpty),
  );

const urlSetIn = (line: string): Option.Option<string> => {
  const [name, ...value] = Str.split(line, "=");
  return pipe(
    value,
    Arr.join("="),
    Str.trim,
    Option.liftPredicate((url: string) => Str.trim(name) === "url" && Str.isNonEmpty(url)),
  );
};

const originUrlIn = (config: string): Option.Option<string> => {
  const [, urls] = pipe(
    sourceLines(config),
    Arr.map(Str.trim),
    Arr.mapAccum("", (section, line): readonly [string, Option.Option<string>] => {
      if (Str.startsWith("[")(line)) {
        return [line, Option.none()];
      }
      return [section, Option.filter(urlSetIn(line), () => section === ORIGIN_SECTION)];
    }),
  );
  return Option.firstSomeOf(urls);
};

const linkedGitDir = Effect.fn(function* linkedGitDir(dir: string, dotGit: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const text = yield* fs.readFileString(dotGit);
  return Option.map(gitDirValue(text), (found) => path.resolve(dir, found));
});

/** @hime5 oxlint-plugin-decision.app-context.app-services */
type AppServices = FileSystem.FileSystem | Path.Path;

const gitDirAt = Effect.fn(function* gitDirAt(dir: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dotGit = path.join(dir, DOT_GIT);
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

const commonDirOf = Effect.fn(function* commonDirOf(gitDir: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const common = yield* fs.readFileString(path.join(gitDir, "commondir")).pipe(Effect.option);
  return Option.match(common, {
    onNone: () => gitDir,
    onSome: (relative) => path.resolve(gitDir, Str.trim(relative)),
  });
});

const remoteSlugOf = Effect.fn(
  function* remoteSlugOf(cwd: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const gitDir = yield* gitDirFrom(path.resolve(cwd));
    if (Option.isNone(gitDir)) {
      return Option.none<string>();
    }
    const commonDir = yield* commonDirOf(gitDir.value);
    const config = yield* fs.readFileString(path.join(commonDir, "config"));
    return Option.flatMap(originUrlIn(config), slugOf);
  },
  Effect.orElseSucceed(() => Option.none<string>()),
);

const repoOf = Effect.fn(function* repoOf(cwd: string) {
  const fromActions = yield* Config.option(Config.NonEmptyString("GITHUB_REPOSITORY")).pipe(
    Effect.orElseSucceed(() => Option.none<string>()),
  );
  if (Option.isSome(fromActions)) {
    return fromActions;
  }
  return yield* remoteSlugOf(cwd);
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
    const services = yield* Effect.context<AppServices>();
    const known = yield* Cache.make({
      capacity: REMEMBERED_FOLDERS,
      lookup: (cwd: string) => Effect.provideContext(appContextIn(cwd), services),
    });
    return { at: (cwd): Effect.Effect<AppContext> => Cache.get(known, cwd) };
  }),
);
