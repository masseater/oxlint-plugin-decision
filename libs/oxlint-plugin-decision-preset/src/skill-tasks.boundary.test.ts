import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, notDeepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { outputOf } from "@r_masseater/oxlint-trial/findings";
import { lint, makeFolder } from "@r_masseater/oxlint-trial/project";
import { toJson } from "@r_masseater/quinvaro";
import { Effect, FileSystem, Path } from "effect";

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.package-name */
const PACKAGE_NAME = "@r_masseater/oxlint-plugin-decision-preset";

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.solution */
const SOLUTION = {
  jsPlugins: [`${PACKAGE_NAME}/plugin`],
  rules: {
    "decision-preset/exclusive-status": "error",
    "decision-preset/unnecessary-use-effect": "warn",
  },
} as const;

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.mistakes */
const MISTAKES = [
  {
    name: "the package root as a plugin",
    config: { ...SOLUTION, jsPlugins: [PACKAGE_NAME] },
    refusal: `Failed to load JS plugin: ${PACKAGE_NAME}`,
  },
  {
    name: "the decision prefix",
    config: {
      ...SOLUTION,
      rules: { "decision/exclusive-status": "error", "decision/unnecessary-use-effect": "warn" },
    },
    refusal: "Plugin 'decision' not found",
  },
] as const;

const installPreset = Effect.fn(function* installPreset(cwd: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const link = path.join(cwd, "node_modules", PACKAGE_NAME);
  yield* fs.makeDirectory(path.dirname(link), { recursive: true });
  yield* fs.symlink(path.join(import.meta.dirname, ".."), link);
});

const lintWith = Effect.fn(function* lintWith(config: object) {
  const cwd = yield* makeFolder({ "oxlint.config.ts": `export default ${toJson(config)};\n` });
  yield* installPreset(cwd);
  return yield* lint(cwd, { env: { OXLINT_PLUGIN_DECISION: "off" }, format: "default" });
});

const refusesMistake = Effect.fn(function* test({ config, refusal }: (typeof MISTAKES)[number]) {
  const run = yield* lintWith(config);
  notDeepStrictEqual(run.exit, "passed", outputOf(run));
  assertInclude(outputOf(run), refusal);
});

const acceptsSolution = Effect.fn(function* test() {
  const run = yield* lintWith(SOLUTION);
  strictEqual(run.exit, "passed", outputOf(run));
  assertInclude(run.stderr, "OXLINT_PLUGIN_DECISION is off");
});

layer(nodeServices, { excludeTestServices: true })("the apply-decision-preset task", (it) => {
  it.effect("turns on both rules of the plugin entry in oxlint", acceptsSolution);

  it.effect.each(MISTAKES)("is not solved with $name", refusesMistake);
});
