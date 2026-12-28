import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { explanationsIn } from "@r_masseater/oxlint-trial/explanations";
import { findingLines, outputOf } from "@r_masseater/oxlint-trial/findings";
import { lint, makeFolder } from "@r_masseater/oxlint-trial/project";
import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Config, Effect, Option, Order, Redacted, String as Str, pipe } from "effect";

import { EXAMPLE_FAIL_JS, EXAMPLE_PASS_JS, EXAMPLE_PLUGIN_MJS } from "./example.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.live.provider-failure */
const PROVIDER_FAILURE = /http \d+|network:|timeout|is not set/u;

/** @hime5 oxlint-plugin-decision.test.live.reported */
const REPORTED = /^(?<where>\S+:\d+:\d+): \[(?<rule>[^\]]+)\].*/u;

/** @hime5 oxlint-plugin-decision.test.live.example-matches */
const EXAMPLE_MATCHES = 19;

/** @hime5 oxlint-plugin-decision.test.live.expected-reports */
const EXPECTED_REPORTS = [
  "fail.js:10:8 no-prompt-injection",
  "fail.js:3:8 name-matches-behavior",
  "fail.js:5:3 no-pii-in-logs",
];

/** @hime5 oxlint-plugin-decision.test.live.rule-entries */
type RuleEntries = Readonly<Record<string, unknown>>;

/** @hime5 oxlint-plugin-decision.test.live.example-rules */
const EXAMPLE_RULES: RuleEntries = {
  "decision/no-pii-in-logs": "error",
  "decision/name-matches-behavior": "error",
  "decision/no-prompt-injection": "error",
};

/** @hime5 oxlint-plugin-decision.test.live.mixed-rules */
const MIXED_RULES: RuleEntries = {
  ...EXAMPLE_RULES,
  "decision/no-prompt-injection": ["error", { model: "cloudflare/@cf/cloudflare/clef-flash" }],
};

/** @hime5 oxlint-plugin-decision.test.live.mixed-models */
const MIXED_MODELS = [
  "name-matches-behavior typesafe/jev-latest",
  "no-pii-in-logs typesafe/jev-latest",
  "no-prompt-injection cloudflare/@cf/cloudflare/clef-flash",
];

const reportedIn = (run: Parameters<typeof findingLines>[0]): readonly string[] =>
  pipe(findingLines(run), Arr.map(Str.replace(REPORTED, "$<where> $<rule>")), (all) =>
    Arr.sort(all, Order.String),
  );

/** @hime5 oxlint-plugin-decision.test.live.plugin */
const LIVE_PLUGIN = `
import { createDecisionPlugin } from "@r_masseater/oxlint-plugin-decision";
import { rules } from "./example-plugin.mjs";

export default createDecisionPlugin({ model: "typesafe/jev-latest", rules });
`;

const lintLive = Effect.fn(function* lintLive(rules: RuleEntries) {
  const key = yield* Config.Redacted("TYPESAFE_API_KEY");
  const token = yield* Config.Redacted("CLOUDFLARE_API_TOKEN");
  const account = yield* Config.NonEmptyString("CLOUDFLARE_ACCOUNT_ID");
  const config = { jsPlugins: ["./plugin.mjs"], ignorePatterns: ["*.mjs", "*.config.ts"], rules };
  const cwd = yield* makeFolder({
    "example-plugin.mjs": EXAMPLE_PLUGIN_MJS,
    "plugin.mjs": LIVE_PLUGIN,
    "oxlint.config.ts": `export default ${toJson(config)};\n`,
    "fail.js": EXAMPLE_FAIL_JS,
    "pass.js": EXAMPLE_PASS_JS,
  });
  const run = yield* lint(cwd, {
    env: {
      TYPESAFE_API_KEY: Redacted.value(key),
      CLOUDFLARE_API_TOKEN: Redacted.value(token),
      CLOUDFLARE_ACCOUNT_ID: account,
      OXLINT_DECISION_EXPLAIN: "json",
    },
  });
  strictEqual(PROVIDER_FAILURE.test(outputOf(run)), false, outputOf(run));
  return { reported: reportedIn(run), explanations: explanationsIn(run) };
});

const answersLive = Effect.fn(function* test() {
  const { reported } = yield* lintLive(EXAMPLE_RULES);
  deepStrictEqual(reported, EXPECTED_REPORTS);
});

const mixedLive = Effect.fn(function* test() {
  const { reported, explanations } = yield* lintLive(MIXED_RULES);
  const asked = pipe(
    explanations,
    Arr.map(({ rule, model }) => `${rule} ${model}`),
    Arr.dedupe,
    (all) => Arr.sort(all, Order.String),
  );
  deepStrictEqual(
    { reported, asked, matches: explanations.length },
    { reported: EXPECTED_REPORTS, asked: MIXED_MODELS, matches: EXAMPLE_MATCHES },
  );
});

const probabilitiesLive = Effect.fn(function* test() {
  const { explanations } = yield* lintLive(EXAMPLE_RULES);
  const probabilities = pipe(
    explanations,
    Arr.flatMap(({ file, line, rule, yes }) =>
      pipe(
        Option.fromUndefinedOr(yes),
        Option.map((probability) => `${file}:${String(line)} ${rule} ${String(probability)}`),
        Option.toArray,
      ),
    ),
  );
  yield* Effect.log(pipe(probabilities, Arr.join("\n")));
  strictEqual(probabilities.length, EXAMPLE_MATCHES);
});

layer(nodeServices, { excludeTestServices: true })("the live decision model APIs", (it) => {
  it.effect("reports exactly the example's violations without a provider failure", answersLive);

  it.effect(
    "answers each rule with the model its rule options pick, Jev and Clef in one run",
    mixedLive,
  );

  it.effect("logs the probability of every answer about the example", probabilitiesLive);
});
