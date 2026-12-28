import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import {
  assertInclude,
  deepStrictEqual,
  notDeepStrictEqual,
  strictEqual,
} from "@effect/vitest/utils";
import { findingLines, outputOf } from "@r_masseater/oxlint-trial/findings";
import { installPreset, lint, makeFolder } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, choose, lineWith, yes } from "@r_masseater/oxlint-trial/replies";
import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Record as Rec, String as Str, pipe } from "effect";

import { exclusiveStatus, presetRules } from "./index.ts";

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
  const ruleIds = pipe(
    presetRules,
    Arr.map(({ id }) => `decision-preset/${id}`),
  );
  deepStrictEqual<readonly string[]>(Rec.keys(SOLUTION.rules), ruleIds);
  const run = yield* lintWith(SOLUTION);
  strictEqual(run.exit, "passed", outputOf(run));
  assertInclude(run.stderr, "OXLINT_PLUGIN_DECISION is off");
});

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.view */
const VIEW = `export function View({ items }) {
  const [names, setNames] = useState([]);
  const [isLoading, setLoading] = useState(false), [isError, setError] = useState(false);
  useEffect(() => setNames(items.map(({ name }) => name)), [items]);
  return <List names={names} isLoading={isLoading} isError={isError} />;
}
`;

const findsBoth = answering((asked) => {
  if (asked.type === "choice") {
    return choose({ choice: lineWith(asked, "isLoading"), probability: 0.95 });
  }
  return yes();
});

const reportsBoth = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(findsBoth);
  const config = { ...SOLUTION, categories: { correctness: "off" } };
  const cwd = yield* makeFolder({
    "oxlint.config.ts": `export default ${toJson(config)};\n`,
    "a.tsx": VIEW,
  });
  yield* installPreset(cwd);
  const run = yield* lint(cwd, { env });
  const model = "cloudflare/@cf/cloudflare/clef-flash";
  deepStrictEqual(
    findingLines(run),
    [
      `a.tsx:3:3: [exclusive-status] ${model} answered yes (0.95 >= 0.90): 状態は排他的なstatusを持つ判別共用体で表し、booleanフラグの組を使わない。 [Error/decision-preset(exclusive-status)]`,
      `a.tsx:4:3: [unnecessary-use-effect] ${model} answered yes (0.95 >= 0.90): useEffectは外部システムとの同期にだけ使い、値の導出・状態の調整・イベント起因の処理は、レンダリング中かイベントハンドラーで行う。 [Warning/decision-preset(unnecessary-use-effect)]`,
    ],
    outputOf(run),
  );
});

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.own-plugin */
const OWN_PLUGIN = `import { createDecisionPlugin } from "@r_masseater/oxlint-plugin-decision";
import { exclusiveStatus, unnecessaryUseEffect } from "${PACKAGE_NAME}";

export default createDecisionPlugin({
  name: "team",
  rules: [exclusiveStatus, { ...unnecessaryUseEffect, message: "This effect is not needed." }],
});
`;

const worksInOwnPlugin = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(findsBoth);
  const config = {
    categories: { correctness: "off" },
    jsPlugins: ["./plugin.mjs"],
    ignorePatterns: ["plugin.mjs", "oxlint.config.ts"],
    rules: { "team/exclusive-status": "error", "team/unnecessary-use-effect": "error" },
  };
  const cwd = yield* makeFolder({
    "oxlint.config.ts": `export default ${toJson(config)};\n`,
    "plugin.mjs": OWN_PLUGIN,
    "a.tsx": VIEW,
  });
  yield* installPreset(cwd);
  const run = yield* lint(cwd, { env });
  const told = pipe(
    findingLines(run),
    Arr.map((line) => Str.replace(/^.*\(0\.95 >= 0\.90\): /u, "")(line)),
  );
  deepStrictEqual(
    told,
    [
      `${exclusiveStatus.message} [Error/team(exclusive-status)]`,
      "This effect is not needed. [Error/team(unnecessary-use-effect)]",
    ],
    outputOf(run),
  );
});

layer(nodeServices, { excludeTestServices: true })("the apply-decision-preset task", (it) => {
  it.effect("turns on every rule of the plugin entry in oxlint", acceptsSolution);

  it.effect("reports what breaks the rules, with their messages", reportsBoth);

  it.effect("puts the rules into another plugin with a message of its own", worksInOwnPlugin);

  it.effect.each(MISTAKES)("is not solved with $name", refusesMistake);
});
