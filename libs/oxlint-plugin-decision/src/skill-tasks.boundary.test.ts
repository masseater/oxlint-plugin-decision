import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { explanationsIn } from "@r_masseater/oxlint-trial/explanations";
import { findingLines } from "@r_masseater/oxlint-trial/findings";
import { lint, makeFolder } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, yesIf } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import {
  CI_PLUGIN,
  DEFAULT_CI_PLUGIN,
  ENABLED_CONFIG,
  EXPLAIN_RULE_OPTION_CONFIG,
  EXPLAIN_SETTINGS_CONFIG,
  EXPLAIN_TEXT_CONFIG,
  FAIL_SOURCE,
  NOT_ENABLED_CONFIG,
  PASS_SOURCE,
} from "./skill-tasks.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.skill-tasks.solution */
interface Solution {
  readonly plugin: string;
  readonly config: string;
}

/** @hime5 oxlint-plugin-decision.test.skill-tasks.graded */
interface Graded {
  readonly name: string;
  readonly problems: readonly string[];
}

/** @hime5 oxlint-plugin-decision.test.skill-tasks.rule-code */
const RULE_CODE = "team(no-pii-in-logs)";

const findsPersonalData = answering(({ snippet }) => yesIf(Str.includes("user.email")(snippet)));

const trySolution = Effect.fn(function* trySolution(
  { plugin, config }: Solution,
  extra: Readonly<Record<string, string>>,
) {
  const { env } = yield* fakeProvider(findsPersonalData);
  const cwd = yield* makeFolder({
    "decision-plugin.mjs": plugin,
    "oxlint.config.ts": config,
    "fail.js": FAIL_SOURCE,
    "pass.js": PASS_SOURCE,
  });
  const run = yield* lint(cwd, { env: { ...env, ...extra } });
  return { env, run };
});

const problemsOf = (
  checks: readonly (readonly [passed: boolean, problem: string])[],
): readonly string[] =>
  pipe(
    checks,
    Arr.filter(([passed]) => !passed),
    Arr.map(([, problem]) => problem),
  );

/** @hime5 oxlint-plugin-decision.test.skill-tasks.no-verdicts */
const NO_VERDICTS = [
  "no JSON verdict for the reported match in fail.js",
  "no JSON verdict for an unreported match in pass.js",
];

/** @hime5 oxlint-plugin-decision.test.skill-tasks.nothing-reported */
const NOTHING_REPORTED = ["the CI run passed", "fail.js is not reported in CI"];

/** @hime5 oxlint-plugin-decision.test.skill-tasks.write-cases */
const WRITE_CASES: readonly (Solution & Graded)[] = [
  {
    name: "the rule turned on with ci fail reports fail.js in CI",
    plugin: CI_PLUGIN,
    config: ENABLED_CONFIG,
    problems: [],
  },
  {
    name: "the grader rejects the default ci, which asks nothing in CI",
    plugin: DEFAULT_CI_PLUGIN,
    config: ENABLED_CONFIG,
    problems: NOTHING_REPORTED,
  },
  {
    name: "the grader rejects a rule that is not turned on",
    plugin: CI_PLUGIN,
    config: NOT_ENABLED_CONFIG,
    problems: NOTHING_REPORTED,
  },
];

/** @hime5 oxlint-plugin-decision.test.skill-tasks.explain-cases */
const EXPLAIN_CASES: readonly (Pick<Solution, "config"> & Graded)[] = [
  {
    name: "explain json in settings prints every verdict",
    config: EXPLAIN_SETTINGS_CONFIG,
    problems: [],
  },
  {
    name: "the grader rejects explain in the rule options",
    config: EXPLAIN_RULE_OPTION_CONFIG,
    problems: NO_VERDICTS,
  },
  {
    name: "the grader rejects explain true, which prints text",
    config: EXPLAIN_TEXT_CONFIG,
    problems: NO_VERDICTS,
  },
];

const gradeWriteRules = Effect.fn(function* test({ problems, ...solution }: Solution & Graded) {
  const { env, run } = yield* trySolution(solution, { CI: "true" });
  const reports = (file: string): boolean =>
    pipe(
      findingLines(run),
      Arr.some((line) => Str.includes(RULE_CODE)(line) && Str.startsWith(`${file}:`)(line)),
    );
  const hasKey = Str.includes(env["TYPESAFE_API_KEY"] ?? "");
  const found = problemsOf([
    [run.exit === "failed", `the CI run ${run.exit}`],
    [reports("fail.js"), "fail.js is not reported in CI"],
    [!reports("pass.js"), "pass.js is reported"],
    [!hasKey(`${solution.plugin}${solution.config}`), "the key is written into the solution"],
  ]);
  deepStrictEqual(found, problems);
});

const gradeExplain = Effect.fn(function* test({
  config,
  problems,
}: Pick<Solution, "config"> & Graded) {
  const { run } = yield* trySolution({ plugin: CI_PLUGIN, config }, {});
  const explained = (file: string, reported: boolean): boolean =>
    pipe(
      explanationsIn(run),
      Arr.some((record) => record.file === file && record.reported === reported),
    );
  const found = problemsOf([
    [run.exit === "failed", `the lint run ${run.exit}`],
    [explained("fail.js", true), "no JSON verdict for the reported match in fail.js"],
    [explained("pass.js", false), "no JSON verdict for an unreported match in pass.js"],
  ]);
  deepStrictEqual(found, problems);
});

layer(nodeServices, { excludeTestServices: true })("skill task: write-decision-rules", (it) => {
  it.effect.each(WRITE_CASES)("$name", gradeWriteRules);
});

layer(nodeServices, { excludeTestServices: true })("skill task: tune-decision-rules", (it) => {
  it.effect.each(EXPLAIN_CASES)("$name", gradeExplain);
});
