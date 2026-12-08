import { Array as Arr, Effect, FileSystem, Option, Path, String as Str, pipe } from "effect";
import type { Scope } from "effect";
import type { PlatformError } from "effect/PlatformError";

import type { DecisionPluginSetup, DecisionRule } from "#/decision/index.ts";

import type { MockTypesafe } from "./mock-typesafe.test.support.ts";
import {
  cacheDirOf,
  diagnosticsOf,
  firstSpan,
  mockEnv,
  projectFilesFor,
  runOxlint,
  writeProject,
} from "./oxlint.test.support.ts";
import type {
  OxlintDiagnostic,
  OxlintRun,
  OxlintSpan,
  Services,
  TestError,
} from "./oxlint.test.support.ts";

/**
 * Source file that logs personal data, with an emoji and trailing spaces to test location offsets.
 * @internal
 * @hime5 oxlint-plugin-decision.test.location-fixture.source
 */
export const SOURCE =
  "// Context 🐱\nexport function logUser(user) {\n\n\tconsole.log(user.email, user.phone);  \n}\n";

/**
 * Comment lines placed before the logging code to push it far into a large file.
 * @hime5 oxlint-plugin-decision.test.location-fixture.padding-lines
 */
const PADDING_LINES = 600;
/**
 * Logging source preceded by many comment lines, to test locations in a long file.
 * @internal
 * @hime5 oxlint-plugin-decision.test.location-fixture.large-source
 */
export const LARGE_SOURCE = `${Str.repeat(PADDING_LINES)("// Context\n")}${SOURCE}`;
/**
 * Call that logs personal data, which the location question must select.
 * @internal
 * @hime5 oxlint-plugin-decision.test.location-fixture.log-call
 */
export const LOG_CALL = "console.log(user.email, user.phone);";

/**
 * Snippet size limit large enough that the whole fixture file is sent.
 * @hime5 oxlint-plugin-decision.test.location-fixture.max-snippet-chars
 */
const MAX_SNIPPET_CHARS = 64_000;

/**
 * Decision rule asking whether a file logs personal data, with a follow-up question that locates
 * the call.
 * @internal
 * @hime5 oxlint-plugin-decision.test.location-fixture.file-rule
 */
export const fileRule: DecisionRule = {
  id: "no-personal-data",
  target: "file",
  question: "Does this file log personal data?",
  cutoff: 0.9,
  location: { question: "Select the call that logs personal data.", cutoff: 0.8 },
};

/**
 * One oxlint run with the diagnostics it printed.
 * @internal
 */
export interface Linted {
  readonly run: OxlintRun;
  readonly diagnostics: readonly OxlintDiagnostic[];
}

/**
 * Fixture project directory with a way to lint it once more.
 * @internal
 */
export interface LocationProject {
  readonly cwd: string;
  readonly lint: Effect.Effect<Linted, TestError, Services>;
}

/**
 * Overrides for the fixture project: source text, plugin options and API token.
 * @internal
 */
export interface ProjectSetup {
  readonly text?: string;
  readonly options?: Partial<DecisionPluginSetup>;
  readonly token?: string;
}

/**
 * Command-line arguments that run oxlint once on the fixture source with JSON output.
 * @hime5 oxlint-plugin-decision.test.location-fixture.oxlint-args
 */
const ARGS = [
  "--threads=1",
  "--disable-nested-config",
  "--format=json",
  "-c",
  "oxlint.config.ts",
  "source.ts",
];

/**
 * Writes a project with the decision plugin and a mocked model, ready to lint in CI mode.
 * @internal
 */
export const locationProject = ({
  text = SOURCE,
  options = {},
  token = "test-key",
}: ProjectSetup): Effect.Effect<
  LocationProject,
  PlatformError,
  Services | MockTypesafe | Scope.Scope
> =>
  Effect.gen(function* setup() {
    const project = yield* projectFilesFor(
      {
        ci: "fail",
        maxSnippetChars: MAX_SNIPPET_CHARS,
        rules: [fileRule],
        ...options,
      },
      {},
    );
    const cwd = yield* writeProject({ "source.ts": text, ...project });
    const env = { ...(yield* mockEnv(token)), CI: "1" };
    const lint = Effect.gen(function* lintOnce() {
      const run = yield* runOxlint({ cwd, args: ARGS, env });
      return { run, diagnostics: yield* diagnosticsOf(run) };
    });
    return { cwd, lint };
  });

/**
 * Line of the first diagnostic, if any.
 * @internal
 */
export const lineOf = (diagnostics: readonly OxlintDiagnostic[]): Option.Option<number> =>
  Arr.head(diagnostics).pipe(Option.map((diagnostic) => firstSpan(diagnostic).line));

/**
 * Span of the first diagnostic, if any.
 * @internal
 */
export const spanOf = (diagnostics: readonly OxlintDiagnostic[]): Option.Option<OxlintSpan> =>
  Arr.head(diagnostics).pipe(Option.map((diagnostic) => firstSpan(diagnostic)));

/**
 * Lists the files in the decision cache of a fixture project.
 * @internal
 */
export const cacheEntries = (
  cwd: string,
): Effect.Effect<readonly string[], TestError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* entries() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const dir = yield* cacheDirOf(cwd);
    const names = yield* fs.readDirectory(dir);
    return pipe(
      names,
      Arr.map((name) => path.join(dir, name)),
    );
  });
