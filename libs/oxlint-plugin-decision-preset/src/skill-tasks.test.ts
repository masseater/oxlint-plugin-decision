import { pathToFileURL } from "node:url";

import { it } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import {
  Array as Arr,
  Config,
  Effect,
  Match,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  pipe,
} from "effect";

import { PLUGIN_ENTRY, SOLUTION, WANTED_RULES } from "./skill-tasks.test.fixture.ts";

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

const gradeCandidate = (file: string): Effect.Effect<void, string> =>
  Effect.tryPromise({
    try: (): Promise<unknown> => import(pathToFileURL(file).href),
    catch: () => `cannot load ${file}`,
  }).pipe(
    Effect.flatMap((loaded) =>
      Schema.decodeUnknownEffect(ConfigModule)(loaded).pipe(
        Effect.mapError(() => "the config has no default export"),
      ),
    ),
    Effect.tap(({ default: config }) =>
      Effect.sync(() => {
        deepStrictEqual(problemsOf(config), []);
      }),
    ),
    Effect.asVoid,
  );

it.effect("accepts the expected solution", () =>
  Effect.sync(() => {
    deepStrictEqual(problemsOf(SOLUTION), []);
  }),
);

it.effect("rejects the package root as a plugin", () =>
  Effect.sync(() => {
    deepStrictEqual(
      problemsOf({ ...SOLUTION, jsPlugins: ["@r_masseater/oxlint-plugin-decision-preset"] }),
      [`jsPlugins does not load ${PLUGIN_ENTRY}`],
    );
  }),
);

it.effect("rejects the decision prefix", () =>
  Effect.sync(() => {
    deepStrictEqual(
      problemsOf({
        ...SOLUTION,
        rules: { "decision/exclusive-status": "error", "decision/unnecessary-use-effect": "warn" },
      }),
      ruleProblems({}),
    );
  }),
);

it.effect("grades the config a consumer wrote", () =>
  Config.option(Config.String(CANDIDATE_VARIABLE)).pipe(
    Effect.flatMap(Option.match({ onNone: () => Effect.void, onSome: gradeCandidate })),
  ),
);
