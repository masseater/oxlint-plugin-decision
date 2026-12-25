import { pathToFileURL } from "node:url";

import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Config,
  Effect,
  FileSystem,
  Match,
  Option,
  Path,
  Predicate,
  Record as Rec,
  Schema,
  Stream,
  pipe,
} from "effect";
import type { PlatformError, Scope } from "effect";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process";

import { PLUGIN_ENTRY, SOLUTION, WANTED_RULES } from "./skill-tasks.test.fixture.ts";

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.timeout */
const TIMEOUT = 120_000;

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.passed */
const PASSED = 0;

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.package-name */
const PACKAGE_NAME = "@r_masseater/oxlint-plugin-decision-preset";

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.switched-off */
const SWITCHED_OFF = { OXLINT_PLUGIN_DECISION: "off" };

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.config-file */
const CONFIG_FILE = "oxlint.config.ts";

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.services */
type Services = FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner;

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.plugin-entry-schema */
const PluginEntry = Schema.Union([Schema.String, Schema.Struct({ specifier: Schema.String })]);

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.oxlint-config */
const OxlintConfig = Schema.Struct({
  jsPlugins: Schema.Array(PluginEntry),
  rules: Schema.Record(Schema.String, Schema.Unknown),
});

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.config-module */
const ConfigModule = Schema.Struct({ default: Schema.Unknown });

const specifierOf = (plugin: typeof PluginEntry.Type): string =>
  Match.value(plugin).pipe(
    Match.when(Predicate.isString, (specifier) => specifier),
    Match.orElse(({ specifier }) => specifier),
  );

const pluginProblems = (jsPlugins: typeof OxlintConfig.Type.jsPlugins): readonly string[] =>
  pipe(
    jsPlugins,
    Arr.map(specifierOf),
    Option.liftPredicate((specifiers) => !Arr.contains(specifiers, PLUGIN_ENTRY)),
    Option.map(() => `jsPlugins does not load ${PLUGIN_ENTRY}`),
    Option.toArray,
  );

const ruleProblems = (rules: typeof OxlintConfig.Type.rules): readonly string[] =>
  pipe(
    WANTED_RULES,
    Arr.filter((rule) => !Rec.has(rules, rule)),
    Arr.map((rule) => `rules does not turn on ${rule}`),
  );

const problemsOf = (config: unknown): readonly string[] =>
  Schema.decodeUnknownOption(OxlintConfig)(config).pipe(
    Option.match({
      onNone: () => ["the config is not an object with jsPlugins and rules"],
      onSome: ({ jsPlugins, rules }) => [...pluginProblems(jsPlugins), ...ruleProblems(rules)],
    }),
  );

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.candidate-variable */
const CANDIDATE_VARIABLE = "OXLINT_PLUGIN_DECISION_PRESET_CANDIDATE";

const problemsIn = (file: string): Effect.Effect<readonly string[], string> =>
  Effect.tryPromise({
    try: (): Promise<unknown> => import(pathToFileURL(file).href),
    catch: () => `cannot load ${file}`,
  }).pipe(
    Effect.flatMap((loaded) =>
      Schema.decodeUnknownEffect(ConfigModule)(loaded).pipe(
        Effect.mapError(() => "the config has no default export"),
      ),
    ),
    Effect.map(({ default: config }) => problemsOf(config)),
  );

const projectWith = (
  config: object,
): Effect.Effect<string, PlatformError.PlatformError, Services | Scope.Scope> =>
  Effect.gen(function* project() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "decision-preset-" });
    yield* fs.writeFileString(
      path.join(directory, CONFIG_FILE),
      `export default ${toJson(config)};\n`,
    );
    return directory;
  });

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.graded */
interface Graded {
  readonly name: string;
  readonly config: object;
  readonly problems: readonly string[];
}

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.cases */
const CASES: readonly Graded[] = [
  { name: "accepts the expected solution", config: SOLUTION, problems: [] },
  {
    name: "rejects the package root as a plugin",
    config: { ...SOLUTION, jsPlugins: [PACKAGE_NAME] },
    problems: [`jsPlugins does not load ${PLUGIN_ENTRY}`],
  },
  {
    name: "rejects the decision prefix",
    config: {
      ...SOLUTION,
      rules: { "decision/exclusive-status": "error", "decision/unnecessary-use-effect": "warn" },
    },
    problems: ruleProblems({}),
  },
];

const gradesConfig = ({ config, problems }: Graded): Effect.Effect<void, unknown, Services> =>
  Effect.scoped(
    Effect.gen(function* graded() {
      const path = yield* Path.Path;
      const directory = yield* projectWith(config);
      const found = yield* problemsIn(path.join(directory, CONFIG_FILE));
      deepStrictEqual(found, problems);
    }),
  );

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.grades-candidate */
const gradesCandidate = Effect.gen(function* candidate() {
  const file = yield* Config.option(Config.String(CANDIDATE_VARIABLE));
  if (Option.isSome(file)) {
    const found = yield* problemsIn(file.value);
    deepStrictEqual(found, []);
  }
});

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.package-root */
const packageRoot = Path.Path.pipe(Effect.map((path) => path.join(import.meta.dirname, "..")));

const installPreset = (
  cwd: string,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* install() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* packageRoot;
    const link = path.join(cwd, "node_modules", PACKAGE_NAME);
    yield* fs.makeDirectory(path.dirname(link), { recursive: true });
    yield* fs.symlink(root, link);
  });

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.runs-in-oxlint */
const runsInOxlint = Effect.gen(function* test() {
  const path = yield* Path.Path;
  const root = yield* packageRoot;
  const PATH = yield* Config.String("PATH");
  const cwd = yield* Effect.tap(projectWith(SOLUTION), installPreset);
  const oxlint = yield* ChildProcess.make(
    path.join(root, "node_modules", "oxlint", "bin", "oxlint"),
    ["-c", CONFIG_FILE, CONFIG_FILE],
    { cwd, env: { ...SWITCHED_OFF, PATH }, extendEnv: false },
  );
  const [output, status] = yield* Effect.all(
    [oxlint.all.pipe(Stream.decodeText(), Stream.mkString), oxlint.exitCode],
    { concurrency: "unbounded" },
  );
  strictEqual(Number(status), PASSED, output);
  assertInclude(output, "OXLINT_PLUGIN_DECISION is off");
});

layer(nodeServices, { excludeTestServices: true })("the apply-decision-preset task", (it) => {
  it.effect.each(CASES)("$name", gradesConfig, TIMEOUT);

  it.effect("grades the config a consumer wrote", () => gradesCandidate, TIMEOUT);

  it.effect(
    "turns on both rules of the plugin entry in oxlint",
    () => Effect.scoped(runsInOxlint),
    TIMEOUT,
  );
});
