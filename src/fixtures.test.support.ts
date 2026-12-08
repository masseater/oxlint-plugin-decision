import { Effect, Layer, Record as Rec, Function as Fn } from "effect";
import type { PlatformError } from "effect/PlatformError";

import type { DecisionPluginSetup, DecisionRule } from "#/decision/index.ts";

import { MockTypesafeLayer } from "./mock-typesafe.test.support.ts";
import type { LoggedRequest, MockTypesafe } from "./mock-typesafe.test.support.ts";
import { packageRoot, projectFilesFor, runOxlint, writeProject } from "./oxlint.test.support.ts";
import type { OxlintRun, Services, TestError } from "./oxlint.test.support.ts";

/**
 * Argument count at which the example lint helper treats its call as data-first.
 * @hime5 oxlint-plugin-decision.test.fixtures.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Environment variables or file contents keyed by name, passed to a test oxlint run.
 * @internal
 */
export type Env = Readonly<Record<string, string>>;

/**
 * Test program that runs oxlint against the mock Typesafe server.
 * @internal
 */
export type MockTest<Value = void> = Effect.Effect<Value, TestError, Services | MockTypesafe>;

/**
 * Time limit for tests that spawn oxlint and wait for model decisions.
 * @internal
 * @hime5 oxlint-plugin-decision.test.fixtures.timeout
 */
export const TIMEOUT = 120_000;
/**
 * Exit status of an oxlint run that reported no errors.
 * @internal
 * @hime5 oxlint-plugin-decision.test.fixtures.passed
 */
export const PASSED = 0;
/**
 * Exit status of an oxlint run that reported errors.
 * @internal
 * @hime5 oxlint-plugin-decision.test.fixtures.failed
 */
export const FAILED = 1;

/**
 * Decision rule asking of every call whether it writes personal data to a log, used as the default
 * rule in tests.
 * @internal
 * @hime5 oxlint-plugin-decision.test.fixtures.call-rule
 */
export const callRule: DecisionRule = {
  id: "any-call",
  target: "call",
  question: "Does this call write personal data to a log?",
  cutoff: 0.8,
};

/**
 * Runs oxlint over the bundled example fixture in a chosen output format with given environment
 * variables.
 * @internal
 */
export const lintExample: {
  (format: string): (env: Env) => Effect.Effect<OxlintRun, PlatformError, Services>;
  (env: Env, format: string): Effect.Effect<OxlintRun, PlatformError, Services>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (env: Env, format: string): Effect.Effect<OxlintRun, PlatformError, Services> =>
    Effect.gen(function* lint() {
      const cwd = yield* packageRoot;
      return yield* runOxlint({
        cwd,
        args: ["--format", format, "-c", "fixtures/example/oxlint.config.ts", "fixtures/example/"],
        env,
      });
    }),
);

/**
 * Inputs for linting a throwaway project: source files, plugin setup, environment, output format
 * and per-rule options.
 * @internal
 */
export interface ProjectRun {
  readonly files: Env;
  readonly options: DecisionPluginSetup;
  readonly env: Env;
  readonly format?: string;
  readonly ruleOptions?: Readonly<Record<string, object>>;
}

/**
 * Writes a temporary project with the decision plugin configured and runs oxlint on its source
 * files.
 * @internal
 */
export const lintProject = ({
  files,
  options,
  env,
  format = "unix",
  ruleOptions,
}: ProjectRun): Effect.Effect<OxlintRun, PlatformError, Services> =>
  Effect.scoped(
    Effect.gen(function* lint() {
      const project = yield* projectFilesFor(options, ruleOptions ?? {});
      const cwd = yield* writeProject({ ...files, ...project });
      return yield* runOxlint({
        cwd,
        args: ["--format", format, "-c", "oxlint.config.ts", ...Rec.keys(files)],
        env,
      });
    }),
  );

/**
 * Counts the questions batched into one logged request to the model server.
 * @internal
 */
export const questionCount = (request: LoggedRequest): number =>
  Rec.keys(request.body.questions).length;

/**
 * Reads which model a logged request asked for.
 * @internal
 */
export const modelOf = (request: LoggedRequest): string => request.body.model;

/**
 * Runs a test program with the mock Typesafe server started and provided.
 * @internal
 */
export const withMock = <Value>(
  effect: Effect.Effect<Value, TestError, MockTypesafe | Services>,
): Effect.Effect<Value, TestError, Services> =>
  MockTypesafeLayer.pipe(
    Layer.build,
    Effect.flatMap((context) => Effect.provideContext(effect, context)),
    Effect.scoped,
  );

/**
 * Joins the standard output and error of an oxlint run for assertions on everything it printed.
 * @internal
 */
export const outputOf = (run: OxlintRun): string => `${run.stdout}${run.stderr}`;
