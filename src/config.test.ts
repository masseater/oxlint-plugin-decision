import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/node-repo/text";
import { Effect, Array as Arr, Record as Rec, String as Str, pipe } from "effect";

import type { DecisionPluginSetup, DecisionRule } from "#/decision/index.ts";

import { PASSED, TIMEOUT, lintProject, outputOf, withMock } from "./fixtures.test.support.ts";
import { loggedRequests } from "./mock-typesafe.test.support.ts";
import {
  configSource,
  mockEnv,
  pluginPath,
  runOxlint,
  writeProject,
} from "./oxlint.test.support.ts";
import type { Services, TestError } from "./oxlint.test.support.ts";

/** @hime5 oxlint-plugin-decision.test.config.unknown-option Plugin-level field the setup schema does not know, which must be refused as an excess property. */
const UNKNOWN_OPTION: object = { foo: 1 };

/** @hime5 oxlint-plugin-decision.test.config.repo-context Rule context with a scope that does not exist, which configuration must refuse. */
const REPO_CONTEXT: object = { context: { scope: "repo" } };

/** @hime5 oxlint-plugin-decision.test.config.unknown-provider Model setting whose provider prefix matches no known provider, so it is refused as not a decision model. */
const UNKNOWN_PROVIDER: object = { model: "acme/model-1" };

/** @hime5 oxlint-plugin-decision.test.config.chat-model Workers AI chat model, which configuration must refuse because only decision models may answer rules. */
const CHAT_MODEL: object = { model: "cloudflare/@cf/qwen/qwen3.8-27b" };

/** @hime5 oxlint-plugin-decision.test.config.bare-model Model setting without a provider prefix, which configuration must refuse. */
const BARE_MODEL: object = { model: "jev-latest" };

/** @hime5 oxlint-plugin-decision.test.config.decision-models-only Error text expected whenever a configured model is not a decision model of a known provider. */
const DECISION_MODELS_ONLY = "model must be a decision model";

const customPlugin = (
  dist: string,
): string => `import { createDecisionPlugin, defineDecisionRule } from ${toJson(dist)};

export default createDecisionPlugin({
  name: "custom",
  rules: [
    defineDecisionRule({ id: "code-rule", target: "call", question: "Does this call write personal data to a log?", cutoff: 0.8 }),
    defineDecisionRule({ id: "off-rule", target: "file", question: "Is this a file?", cutoff: 0.8 }),
  ],
});
`;

/** @hime5 oxlint-plugin-decision.test.config.custom-line Diagnostic expected from the custom plugin's enabled rule on the logging file, under the plugin's own name. */
const CUSTOM_LINE =
  "log.js:1:1: [code-rule] typesafe/mock-decider answered yes (0.95 >= 0.80): Does this call write personal data to a log? [Error/custom(code-rule)]";

/** @hime5 oxlint-plugin-decision.test.config.registers-rules Checks that a custom plugin registers each rule under its own id, skips without a key, and asks the model only about the enabled rule. */
const registersRules = Effect.scoped(
  Effect.gen(function* test() {
    const plugin = yield* pluginPath;
    const cwd = yield* writeProject({
      "plugin.mjs": customPlugin(plugin),
      "log.js": "console.log(user.email, user.phone);\n",
      "oxlint.config.ts": configSource({
        jsPlugins: ["./plugin.mjs"],
        settings: { custom: { model: "typesafe/jev-latest", ci: "fail" } },
        rules: { "custom/code-rule": "error" },
      }),
    });
    const args = ["--format", "unix", "-c", "oxlint.config.ts", "log.js"];
    const without = yield* runOxlint({ cwd, args, env: {} });
    strictEqual(without.status, PASSED, outputOf(without));
    assertInclude(without.stderr, "TYPESAFE_API_KEY is not set, skipping typesafe models");
    const withKey = yield* runOxlint({ cwd, args, env: yield* mockEnv("test-key") });
    deepStrictEqual(
      pipe(
        Str.split(withKey.stdout, "\n"),
        Arr.filter((line) => Str.includes("custom(")(line)),
      ),
      [CUSTOM_LINE],
    );
    const requests = yield* loggedRequests;
    deepStrictEqual(
      pipe(
        requests,
        Arr.flatMap(({ body }) => Rec.values(body.questions)),
        Arr.map(({ instructions }) => instructions),
      ),
      [
        'Consider only snippet "s0" in state.snippets. Does this call write personal data to a log?',
      ],
    );
  }),
);

/** @hime5 oxlint-plugin-decision.test.config.below-confident Cutoff just under the 0.8 floor, which configuration must refuse for both rules and locations. */
const BELOW_CONFIDENT = 0.79;

/** @hime5 oxlint-plugin-decision.test.config.above-certain Cutoff above a probability of one, which configuration must refuse. */
const ABOVE_CERTAIN = 1.01;

/** @hime5 oxlint-plugin-decision.test.config.good-rule Valid call rule that each refused configuration varies in a single way. */
const goodRule: DecisionRule = { id: "a", target: "call", question: "Is it bad?", cutoff: 0.8 };

const fileRuleAt = (cutoff: number): DecisionRule => ({
  ...goodRule,
  target: "file",
  location: { question: "Where?", cutoff },
});

/** @hime5 oxlint-plugin-decision.test.config.bad-configs Table of invalid plugin setups, each with the case it covers and the error text the run must print. */
const badConfigs: readonly (readonly [string, DecisionPluginSetup, string])[] = [
  [
    "location is configured for a non-file rule",
    { rules: [{ ...goodRule, location: { question: "Where?", cutoff: 0.8 } }] },
    "location is supported only for file rules",
  ],
  ["a location cutoff is below 0.8", { rules: [fileRuleAt(BELOW_CONFIDENT)] }, "cutoff"],
  ["a rule cutoff is below 0.8", { rules: [{ ...goodRule, cutoff: BELOW_CONFIDENT }] }, "cutoff"],
  ["a location cutoff is above 1", { rules: [fileRuleAt(ABOVE_CERTAIN)] }, "cutoff"],
  [
    "a plugin-level field is unknown",
    { rules: [goodRule], ...UNKNOWN_OPTION },
    "invalid createDecisionPlugin options: Expected no excess property",
  ],
  [
    "two rules share an id",
    { rules: [goodRule, { ...goodRule, target: "file", question: "Other?" }] },
    'oxlint-plugin-decision: rule id "a" is used more than once',
  ],
  [
    "a model names an unknown provider",
    { rules: [goodRule], ...UNKNOWN_PROVIDER },
    DECISION_MODELS_ONLY,
  ],
  ["a model is a chat model", { rules: [goodRule], ...CHAT_MODEL }, DECISION_MODELS_ONLY],
  [
    "a model has no provider prefix",
    { rules: [{ ...goodRule, ...BARE_MODEL }] },
    DECISION_MODELS_ONLY,
  ],
  [
    "a classify rule reports a label it does not list",
    {
      rules: [
        {
          ...goodRule,
          answer: { kind: "classify", labels: { ok: "Fine", bad: "Not fine" }, report: ["worse"] },
        },
      ],
    },
    "every label in report must be one of labels",
  ],
  ["a context scope is unknown", { rules: [{ ...goodRule, ...REPO_CONTEXT }] }, "context"],
];

const refuses = ([, options, expected]: readonly [
  string,
  DecisionPluginSetup,
  string,
]): Effect.Effect<void, TestError, Services> =>
  Effect.gen(function* test() {
    const run = yield* lintProject({
      files: { "pass.js": "ok();\n" },
      options,
      env: {},
      format: "default",
    });
    strictEqual(run.status === PASSED, false);
    assertInclude(outputOf(run), expected);
  });

layer(nodeServices, { excludeTestServices: true })("plugin configuration", (it) => {
  it.effect(
    "registers each rule under its own id and asks only for the enabled ones",
    () => withMock(registersRules),
    TIMEOUT,
  );

  it.effect.each(badConfigs)(
    "refuses a config where %s",
    (badConfig) => refuses(badConfig),
    TIMEOUT,
  );
});
