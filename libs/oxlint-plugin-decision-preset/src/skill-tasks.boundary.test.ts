import { pathToFileURL } from "node:url";

import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { outputOf } from "@r_masseater/oxlint-trial/findings";
import { lint, makeFolder } from "@r_masseater/oxlint-trial/project";
import { toJson } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Match,
  Option,
  Path,
  Predicate,
  Record as Rec,
  Schema,
  pipe,
} from "effect";

import { PLUGIN_ENTRY, SOLUTION, WANTED_RULES } from "./skill-tasks.test.fixture.ts";

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.package-name */
const PACKAGE_NAME = "@r_masseater/oxlint-plugin-decision-preset";

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.config-file */
const CONFIG_FILE = "oxlint.config.ts";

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

const projectWith = (config: object): ReturnType<typeof makeFolder> =>
  makeFolder({ [CONFIG_FILE]: `export default ${toJson(config)};\n` });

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

const gradesConfig = Effect.fn(function* test({ config, problems }: Graded) {
  const path = yield* Path.Path;
  const directory = yield* projectWith(config);
  const found = yield* problemsIn(path.join(directory, CONFIG_FILE));
  deepStrictEqual(found, problems);
});

const installPreset = Effect.fn(function* installPreset(cwd: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const link = path.join(cwd, "node_modules", PACKAGE_NAME);
  yield* fs.makeDirectory(path.dirname(link), { recursive: true });
  yield* fs.symlink(path.join(import.meta.dirname, ".."), link);
});

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.runs-in-oxlint */
const runsInOxlint = Effect.gen(function* test() {
  const cwd = yield* projectWith(SOLUTION);
  yield* installPreset(cwd);
  const run = yield* lint(cwd, { env: { OXLINT_PLUGIN_DECISION: "off" } });
  strictEqual(run.exit, "passed", outputOf(run));
  assertInclude(run.stderr, "OXLINT_PLUGIN_DECISION is off");
});

layer(nodeServices, { excludeTestServices: true })("the apply-decision-preset task", (it) => {
  it.effect.each(CASES)("$name", gradesConfig);

  it.effect("turns on both rules of the plugin entry in oxlint", () => runsInOxlint);
});
