import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import type { NodeServices } from "@effect/platform-node/NodeServices";
import { toJson } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Layer,
  Match,
  Option,
  Path,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";

import { startOxlint } from "./oxlint.ts";

/** @hime5 oxlint-trial.project.package-specifier */
const PACKAGE_SPECIFIER = '"@r_masseater/oxlint-plugin-decision"';

/** @hime5 oxlint-trial.project.config-file */
const CONFIG_FILE = "oxlint.config.ts";

/** @hime5 oxlint-trial.project.files */
type Files = Readonly<Record<string, string>>;

/** @hime5 oxlint-trial.project.plugin-use */
interface PluginUse {
  readonly setup: object;
  readonly rules?: Readonly<Record<string, unknown>>;
  readonly settings?: object;
  readonly jsPlugins?: readonly string[];
}

/** @hime5 oxlint-trial.project.project */
interface Project extends PluginUse {
  readonly files: Files;
}

/** @hime5 oxlint-trial.project.how */
interface How {
  readonly env: Readonly<Record<string, string>>;
  readonly format?: "unix" | "json" | "default";
}

/** @hime5 oxlint-trial.project.named-rules */
const NamedRules = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  rules: Schema.Array(Schema.Struct({ id: Schema.String })),
});

const decodeNamedRules = Schema.decodeUnknownOption(NamedRules);

const sourceOf = (value: unknown): string =>
  Match.value(value).pipe(
    Match.when(Predicate.isFunction, String),
    Match.when(
      Arr.isArray,
      (items: readonly unknown[]) => `[${pipe(items, Arr.map(sourceOf), Arr.join(", "))}]`,
    ),
    Match.when(Predicate.isReadonlyObject, (record) => {
      const fields = pipe(
        Rec.toEntries(record),
        Arr.map(([key, field]) => `${toJson(key)}: ${sourceOf(field)}`),
      );
      return `{ ${pipe(fields, Arr.join(", "))} }`;
    }),
    Match.orElse(toJson),
  );

const everyRuleOf = (setup: object): Readonly<Record<string, unknown>> => {
  const { name = "decision", rules } = Option.getOrThrow(decodeNamedRules(setup));
  return pipe(
    rules,
    Arr.map(({ id }) => [`${name}/${id}`, "error"] as const),
    Rec.fromEntries,
  );
};

export const pluginFiles = ({ setup, rules, settings = {}, jsPlugins = [] }: PluginUse): Files => {
  const config = {
    categories: { correctness: "off" },
    jsPlugins: ["./plugin.mjs", ...jsPlugins],
    ignorePatterns: ["*.mjs", CONFIG_FILE],
    rules: rules ?? everyRuleOf(setup),
    settings,
  };
  const model = "typesafe/jev-latest";
  return {
    "plugin.mjs": `import { createDecisionPlugin } from ${PACKAGE_SPECIFIER};\n\nexport default createDecisionPlugin(${sourceOf({ model, ...setup })});\n`,
    [CONFIG_FILE]: `export default ${toJson(config)};\n`,
  };
};

const onNode = <Value, Failure>(
  effect: Effect.Effect<Value, Failure, NodeServices | Scope.Scope>,
): Effect.Effect<Value, never, Scope.Scope> =>
  Layer.build(nodeServices).pipe(
    Effect.flatMap((node) => Effect.provideContext(effect, node)),
    Effect.orDie,
  );

export const writeFiles = (cwd: string, files: Files): Effect.Effect<void> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const built = path.join(import.meta.dirname, "../../oxlint-plugin-decision/dist/index.mjs");
    const install = Str.replaceAll(PACKAGE_SPECIFIER, toJson(built));
    for (const [name, text] of Rec.toEntries(files)) {
      const file = path.join(cwd, name);
      yield* fs.makeDirectory(path.dirname(file), { recursive: true });
      yield* fs.writeFileString(file, install(text));
    }
  }).pipe(onNode, Effect.scoped);

export const makeFolder = (files: Files): Effect.Effect<string, never, Scope.Scope> =>
  Effect.gen(function* make() {
    const fs = yield* FileSystem.FileSystem;
    const created = yield* fs.makeTempDirectoryScoped({ prefix: "decision-" });
    const cwd = yield* fs.realPath(created);
    yield* writeFiles(cwd, files);
    return cwd;
  }).pipe(onNode);

export const makeProject = ({ files, ...use }: Project): ReturnType<typeof makeFolder> =>
  makeFolder({ ...pluginFiles(use), ...files });

export const startLint = (
  cwd: string,
  { env, format = "unix" }: How,
): ReturnType<typeof startOxlint> =>
  startOxlint({
    cwd,
    args: ["--threads=1", `--format=${format}`, "-c", CONFIG_FILE, "."],
    env,
  });

export const lint = (
  cwd: string,
  how: How,
): Effect.Success<ReturnType<typeof startLint>>["ended"] =>
  startLint(cwd, how).pipe(
    Effect.flatMap(({ ended }) => ended),
    Effect.scoped,
  );

export const lintOnce = ({
  files,
  env,
  format = "unix",
  ...use
}: Project & How): ReturnType<typeof lint> =>
  makeProject({ files, ...use }).pipe(
    Effect.flatMap((cwd) => lint(cwd, { env, format })),
    Effect.scoped,
  );
