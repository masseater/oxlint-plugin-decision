import { toJson } from "@r_masseater/node-repo/text";
import {
  Array as Arr,
  Config,
  Effect,
  FileSystem,
  Option,
  Path,
  Predicate,
  Schema,
  Stream,
  Record as Rec,
  String as Str,
  pipe,
  Function as Fn,
} from "effect";
import type { Scope } from "effect";
import type { HttpServerError } from "effect/http";
import type { PlatformError } from "effect/PlatformError";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process";

import type { DecisionPluginSetup } from "#/decision/index.ts";
import { CACHE_DIR } from "#/serve-decisions/index.test.support.ts";

import { MockTypesafe } from "./mock-typesafe.test.support.ts";

/**
 * Argument count at which the project file builder treats its call as data-first.
 * @hime5 oxlint-plugin-decision.test.oxlint.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Exit status and captured output of one oxlint process.
 * @internal
 */
export interface OxlintRun {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Working directory, arguments and environment for spawning oxlint.
 * @internal
 */
export interface OxlintCall {
  readonly cwd: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/**
 * Platform services the oxlint test helpers need to write files and spawn processes.
 * @internal
 */
export type Services = FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner;

/**
 * Failures a test that runs oxlint against the mock server can end with.
 * @internal
 */
export type TestError =
  | PlatformError
  | Schema.SchemaError
  | Config.ConfigError
  | HttpServerError.ServeError;

/**
 * Variables copied from the test process into oxlint, so the child keeps its path, proxy,
 * certificates and coverage settings without inheriting everything else.
 * @hime5 oxlint-plugin-decision.test.oxlint.passed-env
 */
const PASSED_ENV = [
  "PATH",
  "HOME",
  "HTTPS_PROXY",
  "https_proxy",
  "NO_PROXY",
  "no_proxy",
  "NODE_EXTRA_CA_CERTS",
  "NODE_USE_ENV_PROXY",
  "SSL_CERT_FILE",
  "NODE_V8_COVERAGE",
] as const;

/**
 * Plugin names whose diagnostics come from decision rules, used to filter oxlint output down to
 * them.
 * @hime5 oxlint-plugin-decision.test.oxlint.decision-plugins
 */
const DECISION_PLUGINS = ["decision", "team"] as const;

/**
 * Model a generated test plugin uses when the test setup names none.
 * @hime5 oxlint-plugin-decision.test.oxlint.typesafe-default
 */
const TYPESAFE_DEFAULT = "typesafe/jev-latest";

/** Resolves a path inside the oxlint-plugin-decision package directory. */
const inPackage = (...segments: readonly string[]): Effect.Effect<string, never, Path.Path> =>
  Effect.gen(function* resolve() {
    const path = yield* Path.Path;
    return path.join(import.meta.dirname, "..", ...segments);
  });

/**
 * Directory of the oxlint-plugin-decision package, where the example fixtures run.
 * @internal
 * @hime5 oxlint-plugin-decision.test.oxlint.package-root
 */
export const packageRoot = inPackage();
/**
 * Built plugin entry that generated test projects import.
 * @internal
 * @hime5 oxlint-plugin-decision.test.oxlint.plugin-path
 */
export const pluginPath = inPackage("dist", "index.mjs");
/**
 * Location of the decision cache inside a project root.
 * @internal
 */
export const cacheDirOf = (root: string): Effect.Effect<string, never, Path.Path> =>
  Path.Path.pipe(Effect.map((path) => path.join(root, CACHE_DIR)));

/**
 * Values of the passed-through variables that are set in the test process.
 * @internal
 * @hime5 oxlint-plugin-decision.test.oxlint.inherited-env
 */
export const inheritedEnv: Effect.Effect<Readonly<Record<string, string>>> = Effect.map(
  pipe(
    PASSED_ENV,
    Arr.map((name) => Config.option(Config.String(name)).pipe(Effect.orDie)),
    Effect.all,
  ),
  (values) =>
    Rec.fromEntries(
      pipe(
        Arr.zip(PASSED_ENV, values),
        Arr.flatMap(([name, value]) =>
          Option.match(value, { onNone: () => [], onSome: (found) => [[name, found] as const] }),
        ),
      ),
    ),
);

/** Collects a byte stream into decoded text. */
const textOf = <Err, Req>(
  stream: Stream.Stream<Uint8Array, Err, Req>,
): Effect.Effect<string, Err, Req> => stream.pipe(Stream.decodeText(), Stream.mkString);

/**
 * Spawns the package's oxlint binary with a clean environment and captures its status and output.
 * @internal
 */
export const runOxlint = ({
  cwd,
  args,
  env,
}: OxlintCall): Effect.Effect<OxlintRun, PlatformError, Services> =>
  Effect.scoped(
    Effect.gen(function* run() {
      const bin = yield* inPackage("node_modules", "oxlint", "bin", "oxlint");
      const inherited = yield* inheritedEnv;
      const handle = yield* ChildProcess.make(bin, args, {
        cwd,
        env: { ...inherited, ...env },
        extendEnv: false,
      });
      const [stdout, stderr, status] = yield* Effect.all(
        [textOf(handle.stdout), textOf(handle.stderr), handle.exitCode],
        { concurrency: "unbounded" },
      );
      return { stdout, stderr, status: Number(status) };
    }),
  );

/**
 * Deletes the decision cache of a project so the next run asks the model again.
 * @internal
 */
export const removeCache = (root: string): Effect.Effect<void, PlatformError, Services> =>
  Effect.gen(function* remove() {
    const fs = yield* FileSystem.FileSystem;
    const cacheDir = yield* cacheDirOf(root);
    yield* fs.remove(cacheDir, { recursive: true, force: true });
  });

/**
 * Writes files into a scoped temporary directory and returns it.
 * @internal
 */
export const writeProject = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, PlatformError, Services | Scope.Scope> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const dir = yield* fs.makeTempDirectoryScoped({ prefix: "decision-" });
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([name, content]) => fs.writeFileString(path.join(dir, name), content),
      { concurrency: 1 },
    );
    return dir;
  });

/**
 * Renders an oxlint configuration module that exports the given object.
 * @internal
 */
export const configSource = (config: object): string => `export default ${toJson(config)};\n`;

/** Severity entry for a decision rule, carrying its options when a test gives some. */
const ruleEntry = (options: object | undefined): unknown =>
  Option.match(Option.fromUndefinedOr(options), {
    onNone: () => "error",
    onSome: (value) => ["error", value],
  });

/**
 * Marker key that wraps a function's source while the plugin setup passes through JSON.
 * @hime5 oxlint-plugin-decision.test.oxlint.function-key
 */
const FUNCTION_KEY = "\u0000function";

/**
 * Matches a wrapped function in the JSON setup so its source can be put back as code.
 * @hime5 oxlint-plugin-decision.test.oxlint.serialized-function
 */
const SERIALIZED_FUNCTION = /\{"\\u0000function":(?<source>"(?:[^"\\]|\\.)*")\}/u;

/**
 * Stride of the split result, where text and captured function sources alternate.
 * @hime5 oxlint-plugin-decision.test.oxlint.split-step
 */
const SPLIT_STEP = 2;

/**
 * Remainder that marks a split piece as plain text rather than a captured function.
 * @hime5 oxlint-plugin-decision.test.oxlint.text-part
 */
const TEXT_PART = 0;

/** JSON replacer that wraps functions under the marker key instead of dropping them. */
const withFunctions = (_key: string, value: unknown): unknown => {
  if (Predicate.isFunction(value)) {
    return { [FUNCTION_KEY]: String(value) };
  }
  return value;
};

/** Encodes a plugin setup as JSON with its functions kept as wrapped source. */
const encodeSetup = Schema.encodeUnknownOption(
  Schema.fromJsonString(Schema.Unknown, { replacer: withFunctions }),
);

/** Decodes a JSON string literal holding a function's source. */
const decodeSource = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.String));

/** Turns a captured piece back into function source code, leaving plain text pieces alone. */
const restoreFunction = (part: string, position: number): string => {
  if (position % SPLIT_STEP === TEXT_PART) {
    return part;
  }
  return Option.getOrElse(decodeSource(part), () => part);
};

/** Writes a plugin setup as a JavaScript expression in which callbacks stay real functions. */
const setupSource = (setup: DecisionPluginSetup): string =>
  pipe(
    Option.getOrElse(encodeSetup(setup), () => "{}"),
    Str.split(SERIALIZED_FUNCTION),
    Arr.map(restoreFunction),
    Arr.join(""),
  );

/**
 * Generates the plugin module and oxlint config that enable every decision rule of a setup in a
 * test project.
 * @internal
 */
export const projectFilesFor: {
  (
    ruleOptions: Readonly<Record<string, object>>,
  ): (
    setup: DecisionPluginSetup,
  ) => Effect.Effect<Readonly<Record<string, string>>, never, Path.Path>;
  (
    setup: DecisionPluginSetup,
    ruleOptions: Readonly<Record<string, object>>,
  ): Effect.Effect<Readonly<Record<string, string>>, never, Path.Path>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (
    setup: DecisionPluginSetup,
    ruleOptions: Readonly<Record<string, object>>,
  ): Effect.Effect<Readonly<Record<string, string>>, never, Path.Path> =>
    pluginPath.pipe(
      Effect.map((plugin) => ({
        "plugin.mjs": `import { createDecisionPlugin } from ${toJson(plugin)};\n\nexport default createDecisionPlugin(${setupSource({ model: TYPESAFE_DEFAULT, ...setup })});\n`,
        "oxlint.config.ts": configSource({
          jsPlugins: ["./plugin.mjs"],
          rules: pipe(
            setup.rules,
            Arr.map(({ id }) => [`decision/${id}`, ruleEntry(ruleOptions[id])] as const),
            Rec.fromEntries,
          ),
        }),
      })),
    ),
);

/**
 * Environment that points the plugin at the mock Typesafe server with a given token, which picks
 * the mock's behavior.
 * @internal
 */
export const mockEnv = (
  token: string,
): Effect.Effect<Readonly<Record<string, string>>, never, MockTypesafe> =>
  MockTypesafe.pipe(
    Effect.map(({ baseURL }) => ({ TYPESAFE_API_KEY: token, TYPESAFE_BASE_URL: baseURL })),
  );

/**
 * Lines of oxlint's unix output that come from decision rules.
 * @internal
 */
export const decisionLines = (run: OxlintRun): readonly string[] =>
  pipe(
    Str.split(run.stdout, "\n"),
    Arr.filter((line) =>
      pipe(
        DECISION_PLUGINS,
        Arr.some((name) => Str.includes(`/${name}(`)(line)),
      ),
    ),
  );

/** Location of a diagnostic label in oxlint's JSON report. */
const Span = Schema.Struct({
  offset: Schema.Finite,
  line: Schema.Finite,
  column: Schema.Finite,
  length: Schema.Finite,
});

/** One finding in oxlint's JSON report with its code, message and labeled spans. */
const Diagnostic = Schema.Struct({
  code: Schema.String,
  message: Schema.String,
  labels: Schema.Array(Schema.Struct({ span: Span })),
});

/** Decoder of oxlint's JSON output into its diagnostics. */
const Report = Schema.fromJsonString(Schema.Struct({ diagnostics: Schema.Array(Diagnostic) }));

/**
 * Finding decoded from oxlint's JSON report.
 * @internal
 */
export type OxlintDiagnostic = typeof Diagnostic.Type;
/**
 * Location decoded from a label in oxlint's JSON report.
 * @internal
 */
export type OxlintSpan = typeof Span.Type;

/**
 * Decodes an oxlint JSON run and keeps the findings that decision rules produced.
 * @internal
 */
export const diagnosticsOf = (
  run: OxlintRun,
): Effect.Effect<readonly OxlintDiagnostic[], Schema.SchemaError> =>
  Schema.decodeEffect(Report)(run.stdout).pipe(
    Effect.map(({ diagnostics }) =>
      pipe(
        diagnostics,
        Arr.filter((diagnostic) =>
          pipe(
            DECISION_PLUGINS,
            Arr.some((name) => Str.startsWith(`${name}(`)(diagnostic.code)),
          ),
        ),
      ),
    ),
  );

/**
 * Location of the first label of a finding, which tests compare against the expected position.
 * @internal
 */
export const firstSpan = (diagnostic: OxlintDiagnostic): OxlintSpan =>
  Option.getOrThrow(Arr.head(diagnostic.labels)).span;
