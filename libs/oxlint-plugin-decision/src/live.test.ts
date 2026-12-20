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
  Record as Rec,
  Redacted,
  Stream,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process";

import {
  EXAMPLE_FAIL_JS,
  EXAMPLE_PASS_JS,
  EXAMPLE_PLUGIN_MJS,
  DECISION_PLUGINS,
  PASSED_ENV,
} from "./example.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.live.oxlint-run */
interface OxlintRun {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** @hime5 oxlint-plugin-decision.test.live.oxlint-call */
interface OxlintCall {
  readonly cwd: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/** @hime5 oxlint-plugin-decision.test.live.services */
type Services = FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner;

/** @hime5 oxlint-plugin-decision.test.live.test-error */
type TestError = PlatformError | Config.ConfigError;

/** @hime5 oxlint-plugin-decision.test.live.timeout */
const TIMEOUT = 120_000;

const inPackage = (...segments: readonly string[]): Effect.Effect<string, never, Path.Path> =>
  Effect.gen(function* resolve() {
    const path = yield* Path.Path;
    return path.join(import.meta.dirname, "..", ...segments);
  });

/** @hime5 oxlint-plugin-decision.test.live.plugin-path */
const pluginPath = inPackage("dist", "index.mjs");

const inheritedEnv: Effect.Effect<Readonly<Record<string, string>>> = Effect.map(
  pipe(
    PASSED_ENV,
    Arr.map((name) => Config.option(Config.String(name)).pipe(Effect.orDie)),
    Effect.all,
  ),
  (values) =>
    Rec.fromEntries(
      pipe(
        Arr.zip(PASSED_ENV, values),
        Arr.flatMap(([name, value]) =>
          Option.match(value, { onNone: () => [], onSome: (found) => [[name, found] as const] }),
        ),
      ),
    ),
);

const textOf = <Err, Req>(
  stream: Stream.Stream<Uint8Array, Err, Req>,
): Effect.Effect<string, Err, Req> => stream.pipe(Stream.decodeText(), Stream.mkString);

const runOxlint = ({
  cwd,
  args,
  env,
}: OxlintCall): Effect.Effect<OxlintRun, PlatformError, Services> =>
  Effect.scoped(
    Effect.gen(function* run() {
      const bin = yield* inPackage("node_modules", "oxlint", "bin", "oxlint");
      const inherited = yield* inheritedEnv;
      const handle = yield* ChildProcess.make(bin, args, {
        cwd,
        env: { ...inherited, ...env },
        extendEnv: false,
      });
      const [stdout, stderr, status] = yield* Effect.all(
        [textOf(handle.stdout), textOf(handle.stderr), handle.exitCode],
        { concurrency: "unbounded" },
      );
      return { stdout, stderr, status: Number(status) };
    }),
  );

const writeProject = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, PlatformError, Services | Scope.Scope> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const dir = yield* fs.makeTempDirectoryScoped({ prefix: "decision-" });
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([name, content]) => fs.writeFileString(path.join(dir, name), content),
      { concurrency: 1 },
    );
    return dir;
  });

const configSource = (config: object): string => `export default ${toJson(config)};\n`;

const decisionLines = (run: OxlintRun): readonly string[] =>
  pipe(
    Str.split(run.stdout, "\n"),
    Arr.filter((line) =>
      pipe(
        DECISION_PLUGINS,
        Arr.some((name) => Str.includes(`/${name}(`)(line)),
      ),
    ),
  );

const outputOf = (run: OxlintRun): string => `${run.stdout}${run.stderr}`;

/** @hime5 oxlint-plugin-decision.test.live.jev-model */
const JEV_MODEL = "typesafe/jev-latest";

/** @hime5 oxlint-plugin-decision.test.live.clef-model */
const CLEF_MODEL = "cloudflare/@cf/cloudflare/clef-flash";

/** @hime5 oxlint-plugin-decision.test.live.provider-failure */
const PROVIDER_FAILURE = /http \d+|network:|timeout|is not set/u;

/** @hime5 oxlint-plugin-decision.test.live.reported */
const REPORTED = /^(?<where>\S+:\d+:\d+): \[(?<rule>[^\]]+)\]/u;

/** @hime5 oxlint-plugin-decision.test.live.lowest-cutoff-offset */
const LOWEST_CUTOFF_OFFSET = -0.4;

/** @hime5 oxlint-plugin-decision.test.live.example-matches */
const EXAMPLE_MATCHES = 19;

/** @hime5 oxlint-plugin-decision.test.live.expected-reports */
const EXPECTED_REPORTS = Arr.sort(
  [
    "fail.js:3:8 name-matches-behavior",
    "fail.js:5:3 no-pii-in-logs",
    "fail.js:10:8 no-prompt-injection",
  ],
  Order.String,
);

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
  "decision/no-prompt-injection": ["error", { model: CLEF_MODEL }],
};

const livePlugin = (dist: string, cutoff: string): string => `
import { createDecisionPlugin } from ${toJson(dist)};
import { rules } from "./example-plugin.mjs";

export default createDecisionPlugin({
  model: ${toJson(JEV_MODEL)},
  rules: rules.map((rule) => Object.assign({}, rule, ${cutoff})),
});
`;

/** @hime5 oxlint-plugin-decision.test.live.live-run */
interface LiveRun {
  readonly cutoff: string;
  readonly rules: RuleEntries;
}

const exampleProject = ({
  cutoff,
  rules,
}: LiveRun): Effect.Effect<string, TestError, Services | Scope.Scope> =>
  Effect.gen(function* write() {
    const plugin2 = yield* pluginPath;
    return yield* writeProject({
      "example-plugin.mjs": Str.replace(
        '"@r_masseater/oxlint-plugin-decision"',
        toJson(plugin2),
      )(EXAMPLE_PLUGIN_MJS),
      "plugin.mjs": livePlugin(plugin2, cutoff),
      "oxlint.config.ts": configSource({
        jsPlugins: ["./plugin.mjs"],
        rules,
      }),
      "fail.js": EXAMPLE_FAIL_JS,
      "pass.js": EXAMPLE_PASS_JS,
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

/** @hime5 oxlint-plugin-decision.test.live.answers-live */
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

/** @hime5 oxlint-plugin-decision.test.live.mixed-live */
const mixedLive = Effect.gen(function* test() {
  const lines = yield* lintLive({
    cutoff: toJson({ cutoffOffset: LOWEST_CUTOFF_OFFSET }),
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

/** @hime5 oxlint-plugin-decision.test.live.probabilities-live */
const probabilitiesLive = Effect.gen(function* test() {
  const lines = yield* lintLive({
    cutoff: toJson({ cutoffOffset: LOWEST_CUTOFF_OFFSET }),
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
