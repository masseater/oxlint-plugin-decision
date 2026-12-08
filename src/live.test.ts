import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/node-repo/text";
import {
  Array as Arr,
  Config,
  Effect,
  FileSystem,
  Option,
  Order,
  Path,
  Redacted,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";

import { TIMEOUT, outputOf } from "./fixtures.test.support.ts";
import {
  configSource,
  decisionLines,
  packageRoot,
  pluginPath,
  runOxlint,
  writeProject,
} from "./oxlint.test.support.ts";
import type { Services, TestError } from "./oxlint.test.support.ts";

/** @hime5 oxlint-plugin-decision.test.live.jev-model Default decision model the live plugin asks for every rule. */
const JEV_MODEL = "typesafe/jev-latest";

/** @hime5 oxlint-plugin-decision.test.live.clef-model Workers AI model one rule switches to through its options, to check per-rule model choice. */
const CLEF_MODEL = "cloudflare/@cf/cloudflare/clef-flash";

/** @hime5 oxlint-plugin-decision.test.live.provider-failure Output patterns that mean a model provider call failed, which the live runs must never show. */
const PROVIDER_FAILURE = /http \d+|network:|timeout|is not set/u;

/** @hime5 oxlint-plugin-decision.test.live.reported Unix-format oxlint line, capturing the position and the rule of a finding. */
const REPORTED = /^(?<where>\S+:\d+:\d+): \[(?<rule>[^\]]+)\]/u;

/** @hime5 oxlint-plugin-decision.test.live.every-answer Probability cutoff that makes the plugin log every model answer, not only violations. */
const EVERY_ANSWER = 0;

/** @hime5 oxlint-plugin-decision.test.live.example-matches Number of answers the example fixture produces across all rules when every answer is logged. */
const EXAMPLE_MATCHES = 19;

/** @hime5 oxlint-plugin-decision.test.live.expected-reports Violations in the example failing file that the live models must report, sorted by position. */
const EXPECTED_REPORTS = Arr.sort(
  [
    "fail.js:3:8 name-matches-behavior",
    "fail.js:5:3 no-pii-in-logs",
    "fail.js:10:8 no-prompt-injection",
  ],
  Order.String,
);

type RuleEntries = Readonly<Record<string, unknown>>;

/** @hime5 oxlint-plugin-decision.test.live.example-rules Every example decision rule turned on as an error with the default model. */
const EXAMPLE_RULES: RuleEntries = {
  "decision/no-pii-in-logs": "error",
  "decision/name-matches-behavior": "error",
  "decision/no-prompt-injection": "error",
};

/** @hime5 oxlint-plugin-decision.test.live.mixed-rules Example rules with the prompt-injection rule moved to the Clef model, to run two providers in one lint. */
const MIXED_RULES: RuleEntries = {
  ...EXAMPLE_RULES,
  "decision/no-prompt-injection": ["error", { model: CLEF_MODEL }],
};

const livePlugin = (example: string, dist: string, cutoff: string): string => `
import { createDecisionPlugin } from ${toJson(dist)};
import { rules } from ${toJson(example)};

export default createDecisionPlugin({
  model: ${toJson(JEV_MODEL)},
  rules: rules.map((rule) => Object.assign({}, rule, ${cutoff})),
});
`;

interface LiveRun {
  readonly cutoff: string;
  readonly rules: RuleEntries;
}

const exampleProject = ({
  cutoff,
  rules,
}: LiveRun): Effect.Effect<string, TestError, Services | Scope.Scope> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* packageRoot;
    const plugin2 = yield* pluginPath;
    return yield* writeProject({
      "plugin.mjs": livePlugin(
        path.join(root, "fixtures", "example", "plugin.mjs"),
        plugin2,
        cutoff,
      ),
      "oxlint.config.ts": configSource({
        jsPlugins: ["./plugin.mjs"],
        rules,
      }),
      "fail.js": yield* fs.readFileString(path.join(root, "fixtures", "example", "fail.js")),
      "pass.js": yield* fs.readFileString(path.join(root, "fixtures", "example", "pass.js")),
    });
  });

const reportOf = (line: string): Option.Option<string> =>
  Option.fromNullishOr(REPORTED.exec(line)).pipe(
    Option.flatMap((found) => Option.fromUndefinedOr(found.groups)),
    Option.map((groups) => `${String(groups["where"])} ${String(groups["rule"])}`),
  );

const lintLive = (live: LiveRun): Effect.Effect<readonly string[], TestError, Services> =>
  Effect.scoped(
    Effect.gen(function* lint() {
      const key = yield* Config.Redacted("TYPESAFE_API_KEY");
      const token = yield* Config.Redacted("CLOUDFLARE_API_TOKEN");
      const account = yield* Config.NonEmptyString("CLOUDFLARE_ACCOUNT_ID");
      const cwd = yield* exampleProject(live);
      const run = yield* runOxlint({
        cwd,
        args: ["--format", "unix", "-c", "oxlint.config.ts", "fail.js", "pass.js"],
        env: {
          TYPESAFE_API_KEY: Redacted.value(key),
          CLOUDFLARE_API_TOKEN: Redacted.value(token),
          CLOUDFLARE_ACCOUNT_ID: account,
        },
      });
      const lines = decisionLines(run);
      yield* Effect.log(pipe(lines, Arr.join("\n")));
      strictEqual(PROVIDER_FAILURE.test(outputOf(run)), false, outputOf(run));
      return lines;
    }),
  );

const reportsOf = (lines: readonly string[]): readonly string[] =>
  pipe(
    lines,
    Arr.flatMap((line) => Option.toArray(reportOf(line))),
    (sorted) => Arr.sort(sorted, Order.String),
  );

/** @hime5 oxlint-plugin-decision.test.live.answers-live Checks that the live models report exactly the expected violations of the example. */
const answersLive = Effect.gen(function* test() {
  const lines = yield* lintLive({ cutoff: "{}", rules: EXAMPLE_RULES });
  deepStrictEqual(reportsOf(lines), EXPECTED_REPORTS);
});

const modelsOf = (lines: readonly string[]): readonly string[] =>
  Arr.dedupe(
    pipe(
      lines,
      Arr.map((line) => Str.replace(/^.*\] (?<model>\S+) answered.*$/u, "$<model>")(line)),
    ),
  );

/** @hime5 oxlint-plugin-decision.test.live.mixed-live Checks that each rule is answered by the model its options pick, Jev and Clef in one run, and that reports stay the same. */
const mixedLive = Effect.gen(function* test() {
  const lines = yield* lintLive({
    cutoff: toJson({ cutoff: EVERY_ANSWER }),
    rules: MIXED_RULES,
  });
  const injection = pipe(
    lines,
    Arr.filter((line) => Str.includes("[no-prompt-injection]")(line)),
  );
  const others = pipe(
    lines,
    Arr.filter((line) => !Str.includes("[no-prompt-injection]")(line)),
  );
  strictEqual(lines.length, EXAMPLE_MATCHES);
  strictEqual(
    pipe(
      modelsOf(injection),
      Arr.every((model) => Str.includes("clef-flash")(model)),
    ),
    true,
    pipe(injection, Arr.join("\n")),
  );
  strictEqual(
    pipe(
      modelsOf(others),
      Arr.every((model) => Str.includes("typesafe/jev")(model)),
    ),
    true,
    pipe(others, Arr.join("\n")),
  );
  const reported = yield* lintLive({ cutoff: "{}", rules: MIXED_RULES });
  deepStrictEqual(reportsOf(reported), EXPECTED_REPORTS);
});

/** @hime5 oxlint-plugin-decision.test.live.probabilities-live Checks that a zero cutoff logs one answer for every rule match of the example. */
const probabilitiesLive = Effect.gen(function* test() {
  const lines = yield* lintLive({
    cutoff: toJson({ cutoff: EVERY_ANSWER }),
    rules: EXAMPLE_RULES,
  });
  strictEqual(lines.length, EXAMPLE_MATCHES);
});

layer(nodeServices, { excludeTestServices: true })("the live decision model APIs", (it) => {
  it.effect(
    "reports exactly the example's violations without a provider failure",
    () => answersLive,
    TIMEOUT,
  );

  it.effect(
    "answers each rule with the model its rule options pick, Jev and Clef in one run",
    () => mixedLive,
    TIMEOUT,
  );

  it.effect(
    "logs the probability of every answer about the example",
    () => probabilitiesLive,
    TIMEOUT,
  );
});
