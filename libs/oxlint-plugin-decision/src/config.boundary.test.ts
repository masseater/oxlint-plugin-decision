import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import {
  assertInclude,
  deepStrictEqual,
  notDeepStrictEqual,
  strictEqual,
} from "@effect/vitest/utils";
import { findingLines, outputOf } from "@r_masseater/oxlint-trial/findings";
import { lint, lintOnce, makeProject } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { yes, answering } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, Option, Struct, pipe } from "effect";

import { defineDecisionRule } from "./index.ts";

const registersRules = Effect.fn(function* test() {
  const { env, asked } = yield* fakeProvider(answering(yes, "mock-decider"));
  const cwd = yield* makeProject({
    files: { "log.js": "console.log(user.email, user.phone);\n" },
    setup: {
      name: "team",
      rules: [
        {
          id: "code-rule",
          target: "call",
          question: "Does this call write personal data to a log?",
          cutoffOffset: -0.1,
        },
        { id: "off-rule", target: "jsx", question: "Is this an element?", cutoffOffset: -0.1 },
      ],
    },
    settings: { team: { model: "typesafe/jev-latest", ci: "fail" } },
    rules: { "team/code-rule": "error" },
  });
  const without = yield* lint(cwd, { env: {} });
  strictEqual(without.exit, "passed", outputOf(without));
  assertInclude(without.stderr, "TYPESAFE_API_KEY is not set, skipping typesafe models");
  const withKey = yield* lint(cwd, { env });
  deepStrictEqual(findingLines(withKey), [
    "log.js:1:1: [code-rule] typesafe/mock-decider answered yes (0.95 >= 0.80): Does this call write personal data to a log? [Error/team(code-rule)]",
  ]);
  const questions = yield* asked;
  deepStrictEqual(
    pipe(
      questions,
      Arr.map(({ instructions }) => instructions),
    ),
    ['Consider only snippet "s0" in state.snippets. Does this call write personal data to a log?'],
  );
});

/** @hime5 oxlint-plugin-decision.test.config.good-rule */
const goodRule = defineDecisionRule({
  id: "a",
  target: "call",
  question: "Is it bad?",
  cutoffOffset: -0.1,
});

const WITHOUT_ID = Struct.omit(goodRule, ["id"]);

/** @hime5 oxlint-plugin-decision.test.config.not-defined */
const NOT_DEFINED = Option.getOrUndefined(Arr.head(Arr.empty<object>()));

/** @hime5 oxlint-plugin-decision.test.config.whole-file */
const WHOLE_FILE =
  'rule "a" shows the model the whole file, which needs letTheModelReadTheWholeFile: true';

/** @hime5 oxlint-plugin-decision.test.config.decision-models-only */
const DECISION_MODELS_ONLY = "model must be a decision model";

/** @hime5 oxlint-plugin-decision.test.config.bad-id */
const BAD_ID = "id must be lowercase words joined by hyphens";

/** @hime5 oxlint-plugin-decision.test.config.bad-configs */
const badConfigs: readonly (readonly [string, object, string])[] = [
  [
    "a rule asks about the whole file without the option for it",
    { rules: [{ ...goodRule, target: "file" }] },
    WHOLE_FILE,
  ],
  [
    "a rule shows the whole file around a match without the option for it",
    { rules: [{ ...goodRule, context: { scope: "file" } }] },
    WHOLE_FILE,
  ],
  [
    "a rule turns the option for the whole file off",
    { rules: [{ ...goodRule, letTheModelReadTheWholeFile: false }] },
    'at ["letTheModelReadTheWholeFile"]',
  ],
  ...pipe(
    [
      { scope: "comment" },
      { scope: "file" },
      { scope: "lines" },
      { scope: "enclosing", kind: "block" },
    ],
    Arr.map((context): readonly [string, object, string] => [
      `a rule asks about the whole file and shows its ${context.scope}`,
      {
        rules: [{ ...goodRule, target: "file", letTheModelReadTheWholeFile: true, context }],
      },
      `rule "a" asks about the whole file, which has nothing around it, so context.scope cannot be "${context.scope}"`,
    ]),
  ),
  [
    "a location cutoffOffset is below -0.4",
    { rules: [{ ...goodRule, location: { question: "Where?", cutoffOffset: -0.41 } }] },
    'at ["location"]["cutoffOffset"]',
  ],
  [
    "a rule cutoffOffset is below -0.4",
    { rules: [{ ...goodRule, cutoffOffset: -0.41 }] },
    'at ["cutoffOffset"]',
  ],
  [
    "a location cutoffOffset is above 0.1",
    { rules: [{ ...goodRule, location: { question: "Where?", cutoffOffset: 0.11 } }] },
    "cutoffOffset must be between -0.4 and 0.1, which keeps the cutoff from 0.9 between 0.5 and 1",
  ],
  [
    "a rule sets the absolute cutoff the offset replaced",
    { rules: [{ ...goodRule, cutoff: 0.8 }] },
    'at ["cutoff"]',
  ],
  [
    "a plugin-level field is unknown",
    { rules: [goodRule], foo: 1 },
    "invalid createDecisionPlugin options: Expected no excess property",
  ],
  [
    "two rules share an id",
    { rules: [goodRule, { ...goodRule, target: "jsx", question: "Other?" }] },
    'oxlint-plugin-decision: rule id "a" is used more than once',
  ],
  [
    "two rules have no id",
    { rules: [WITHOUT_ID, WITHOUT_ID] },
    'invalid rule "undefined": Missing key\n  |   at ["id"]',
  ],
  [
    "a rule is not defined",
    { rules: [goodRule, NOT_DEFINED] },
    'invalid rule "undefined": Expected object',
  ],
  [
    "a model names an unknown provider",
    { rules: [goodRule], model: "acme/model-1" },
    DECISION_MODELS_ONLY,
  ],
  [
    "a model is a chat model",
    { rules: [goodRule], model: "cloudflare/@cf/qwen/qwen3.8-27b" },
    DECISION_MODELS_ONLY,
  ],
  [
    "a model has no provider prefix",
    { rules: [{ ...goodRule, model: "jev-latest" }] },
    DECISION_MODELS_ONLY,
  ],
  [
    "a rule asks for an answer other than yes or no",
    { rules: [{ ...goodRule, answer: { kind: "classify" } }] },
    'at ["answer"]',
  ],
  ["rules is missing", {}, "oxlint-plugin-decision: rules must list at least one rule"],
  ["no rule is listed", { rules: [] }, "oxlint-plugin-decision: rules must list at least one rule"],
  ["an id has a capital letter", { rules: [{ ...goodRule, id: "noPii" }] }, BAD_ID],
  ["an id has two hyphens in a row", { rules: [{ ...goodRule, id: "no--pii" }] }, BAD_ID],
  ["an id starts with a hyphen", { rules: [{ ...goodRule, id: "-pii" }] }, BAD_ID],
  ["an id ends with a hyphen", { rules: [{ ...goodRule, id: "pii-" }] }, BAD_ID],
  ["an id is empty", { rules: [{ ...goodRule, id: "" }] }, 'invalid rule ""'],
  ["a question is empty", { rules: [{ ...goodRule, question: "" }] }, 'at ["question"]'],
  ["a message is empty", { rules: [{ ...goodRule, message: "" }] }, 'at ["message"]'],
  ["a target is unknown", { rules: [{ ...goodRule, target: "class" }] }, 'at ["target"]'],
  ["a variable name is empty", { rules: [{ ...goodRule, env: [""] }] }, 'at ["env"][0]'],
  ["a rule asks no model", { rules: [{ ...goodRule, model: [] }] }, 'at ["model"]'],
  [
    "a location question is empty",
    { rules: [{ ...goodRule, location: { question: "" } }] },
    'at ["location"]["question"]',
  ],
  [
    "a location has an unknown field",
    { rules: [{ ...goodRule, location: { question: "Where?", line: 1 } }] },
    'at ["location"]["line"]',
  ],
  [
    "the lines before a match are fewer than none",
    { rules: [{ ...goodRule, context: { scope: "lines", before: -1 } }] },
    'at ["context"]["before"]',
  ],
  [
    "the lines after a match are not whole",
    { rules: [{ ...goodRule, context: { scope: "lines", after: 0.5 } }] },
    'at ["context"]["after"]',
  ],
  [
    "an enclosing kind is unknown",
    { rules: [{ ...goodRule, context: { scope: "enclosing", kind: "module" } }] },
    'at ["context"]["kind"]',
  ],
  [
    "a context scope is unknown",
    { rules: [{ ...goodRule, context: { scope: "repo" } }] },
    '| { readonly "scope": "lines", ... } | { readonly "scope": "enclosing", ... }',
  ],
  [
    "an enclosing context has no kind",
    { rules: [{ ...goodRule, context: { scope: "enclosing" } }] },
    'invalid rule "a": Missing key\n  |   at ["context"]["kind"]',
  ],
  ["rules is misspelled", { rule: [goodRule] }, 'at ["rule"]'],
];

const refuses = Effect.fn(function* test([, setup, expected]: (typeof badConfigs)[number]) {
  const files = { "pass.js": "ok();\n" };
  const run = yield* lintOnce({ files, setup, rules: {}, env: {}, format: "default" });
  notDeepStrictEqual(run.exit, "passed");
  assertInclude(outputOf(run), expected);
});

layer(nodeServices, { excludeTestServices: true })("plugin configuration", (it) => {
  it.effect(
    "registers each rule under its own id and asks only for the enabled ones",
    registersRules,
  );

  it.effect.each(badConfigs)("refuses a config where %s", (badConfig) => refuses(badConfig));
});
