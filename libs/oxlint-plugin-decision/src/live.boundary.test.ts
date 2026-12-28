import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { findingLines, outputOf } from "@r_masseater/oxlint-trial/findings";
import { lint, makeFolder } from "@r_masseater/oxlint-trial/project";
import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Config, Effect, Option, Order, Redacted, String as Str, pipe } from "effect";

import { EXAMPLE_FAIL_JS, EXAMPLE_PASS_JS, EXAMPLE_PLUGIN_MJS } from "./example.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.live.provider-failure */
const PROVIDER_FAILURE = /http \d+|network:|timeout|is not set/u;

/** @hime5 oxlint-plugin-decision.test.live.reported */
const REPORTED = /^(?<where>\S+:\d+:\d+): \[(?<rule>[^\]]+)\] (?<model>\S+) answered/u;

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

const livePlugin = (cutoff: string): string => `
import { createDecisionPlugin } from "@r_masseater/oxlint-plugin-decision";
import { rules } from "./example-plugin.mjs";

export default createDecisionPlugin({
  model: "typesafe/jev-latest",
  rules: rules.map((rule) => Object.assign({}, rule, ${cutoff})),
});
`;

/** @hime5 oxlint-plugin-decision.test.live.live-run */
interface LiveRun {
  readonly cutoff: string;
  readonly rules: RuleEntries;
}

/** @hime5 oxlint-plugin-decision.test.live.reports-every-match */
const EVERY_MATCH = "{ cutoffOffset: -0.4 }";

/** @hime5 oxlint-plugin-decision.test.live.report */
type Report = Readonly<Record<string, string>>;

const reportOf = (line: string): Option.Option<Report> =>
  Option.fromNullishOr(REPORTED.exec(line)).pipe(
    Option.flatMap(({ groups }) => Option.fromUndefinedOr(groups)),
  );

const lintLive = Effect.fn(function* lintLive({ cutoff, rules }: LiveRun) {
  const key = yield* Config.Redacted("TYPESAFE_API_KEY");
  const token = yield* Config.Redacted("CLOUDFLARE_API_TOKEN");
  const account = yield* Config.NonEmptyString("CLOUDFLARE_ACCOUNT_ID");
  const config = { jsPlugins: ["./plugin.mjs"], ignorePatterns: ["*.mjs", "*.config.ts"], rules };
  const cwd = yield* makeFolder({
    "example-plugin.mjs": EXAMPLE_PLUGIN_MJS,
    "plugin.mjs": livePlugin(cutoff),
    "oxlint.config.ts": `export default ${toJson(config)};\n`,
    "fail.js": EXAMPLE_FAIL_JS,
    "pass.js": EXAMPLE_PASS_JS,
  });
  const run = yield* lint(cwd, {
    env: {
      TYPESAFE_API_KEY: Redacted.value(key),
      CLOUDFLARE_API_TOKEN: Redacted.value(token),
      CLOUDFLARE_ACCOUNT_ID: account,
    },
  });
  const lines = findingLines(run);
  yield* Effect.log(pipe(lines, Arr.join("\n")));
  strictEqual(PROVIDER_FAILURE.test(outputOf(run)), false, outputOf(run));
  return pipe(lines, Arr.map(reportOf), Arr.getSomes);
});

const placesOf = (reports: readonly Report[]): readonly string[] =>
  pipe(
    reports,
    Arr.map(({ where, rule }) => `${String(where)} ${String(rule)}`),
    (all) => Arr.sort(all, Order.String),
  );

const answersLive = Effect.fn(function* test() {
  const reports = yield* lintLive({ cutoff: "{}", rules: EXAMPLE_RULES });
  deepStrictEqual(placesOf(reports), EXPECTED_REPORTS);
});

const mixedLive = Effect.fn(function* test() {
  const reports = yield* lintLive({ cutoff: EVERY_MATCH, rules: MIXED_RULES });
  strictEqual(reports.length, EXAMPLE_MATCHES);
  const askedWrongly = pipe(
    reports,
    Arr.filter(({ rule, model = "" }) => {
      const isClef = Str.includes("clef-flash")(model);
      const isJev = Str.includes("typesafe/jev")(model);
      return isClef !== (rule === "no-prompt-injection") || isClef === isJev;
    }),
  );
  deepStrictEqual(askedWrongly, []);
  const reported = yield* lintLive({ cutoff: "{}", rules: MIXED_RULES });
  deepStrictEqual(placesOf(reported), EXPECTED_REPORTS);
});

const probabilitiesLive = Effect.fn(function* test() {
  const reports = yield* lintLive({ cutoff: EVERY_MATCH, rules: EXAMPLE_RULES });
  strictEqual(reports.length, EXAMPLE_MATCHES);
});

layer(nodeServices, { excludeTestServices: true })("the live decision model APIs", (it) => {
  it.effect("reports exactly the example's violations without a provider failure", answersLive);

  it.effect(
    "answers each rule with the model its rule options pick, Jev and Clef in one run",
    mixedLive,
  );

  it.effect("logs the probability of every answer about the example", probabilitiesLive);
});
