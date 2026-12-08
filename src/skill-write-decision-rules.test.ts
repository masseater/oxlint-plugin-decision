import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/node-repo/text";
import { Effect, Array as Arr, String as Str, pipe } from "effect";
import type { PlatformError } from "effect/PlatformError";

import { FAILED, PASSED, TIMEOUT, outputOf, withMock } from "./fixtures.test.support.ts";
import { loggedRequests } from "./mock-typesafe.test.support.ts";
import type { MockTypesafe } from "./mock-typesafe.test.support.ts";
import {
  configSource,
  decisionLines,
  mockEnv,
  pluginPath,
  runOxlint,
  writeProject,
} from "./oxlint.test.support.ts";
import type { OxlintRun, Services } from "./oxlint.test.support.ts";

/**
 * Code that logs personal data, which the decision rule must report.
 * @hime5 oxlint-plugin-decision.test.skill-write-decision-rules.fail-source
 */
const FAIL_SOURCE =
  'export const load = (user) => console.log("loaded", user.email, user.phone);\n';

/**
 * Code that logs only an id, which the decision rule must accept.
 * @hime5 oxlint-plugin-decision.test.skill-write-decision-rules.pass-source
 */
const PASS_SOURCE = 'export const notify = (id) => console.log("notified", { userId: id });\n';

/** Plugin module written as the skill teaches, with extra setup text spliced in. */
const pluginSource = (
  dist: string,
  setupExtra: string,
): string => `import { createDecisionPlugin, defineDecisionRule } from ${toJson(dist)};

export default createDecisionPlugin({
  name: "team",
  model: "typesafe/jev-latest",${setupExtra}
  rules: [
    defineDecisionRule({
      id: "no-pii-in-logs",
      target: "call",
      question:
        "Does this call write personal data, such as an email or phone number, to a log or console?",
      cutoff: 0.8,
    }),
  ],
});
`;

/** Writes a project with the plugin and runs oxlint on it against the mock model server. */
const lintTask = (
  setupExtra: string,
  rules: Readonly<Record<string, string>>,
): Effect.Effect<OxlintRun, PlatformError, Services | MockTypesafe> =>
  Effect.scoped(
    Effect.gen(function* lint() {
      const plugin2 = yield* pluginPath;
      const cwd = yield* writeProject({
        "decision-plugin.mjs": pluginSource(plugin2, setupExtra),
        "oxlint.config.ts": configSource({ jsPlugins: ["./decision-plugin.mjs"], rules }),
        "fail.js": FAIL_SOURCE,
        "pass.js": PASS_SOURCE,
      });
      return yield* runOxlint({
        cwd,
        args: ["--format", "unix", "-c", "oxlint.config.ts", "fail.js", "pass.js"],
        env: yield* mockEnv("task-key"),
      });
    }),
  );

/**
 * Config that turns the skill's decision rule on.
 * @hime5 oxlint-plugin-decision.test.skill-write-decision-rules.enabled-rules
 */
const ENABLED = { "team/no-pii-in-logs": "error" };

/**
 * Checks that the setup from the skill reports only the file that logs personal data.
 * @hime5 oxlint-plugin-decision.test.skill-write-decision-rules.expected-solution
 */
const expectedSolution = Effect.gen(function* test() {
  const run = yield* lintTask("", ENABLED);
  strictEqual(run.status, FAILED, outputOf(run));
  const lines = decisionLines(run);
  deepStrictEqual(
    pipe(
      lines,
      Arr.filter((line) => !Str.startsWith("fail.js:")(line)),
    ),
    [],
  );
  assertInclude(pipe(lines, Arr.join("\n")), "[no-pii-in-logs]");
  assertInclude(pipe(lines, Arr.join("\n")), "team(no-pii-in-logs)");
});

/**
 * Checks that an API key written into the plugin setup fails type checking and sends no request.
 * @hime5 oxlint-plugin-decision.test.skill-write-decision-rules.key-in-setup-refused
 */
const keyInSetupIsRefused = Effect.gen(function* test() {
  const run = yield* lintTask('\n  apiKey: "sk-or-in-code",', ENABLED);
  strictEqual(run.status === PASSED, false);
  assertInclude(outputOf(run), "Expected no excess property");
  const requests = yield* loggedRequests;
  deepStrictEqual(requests, []);
});

/**
 * Checks that a rule left off sends no request and reports nothing.
 * @hime5 oxlint-plugin-decision.test.skill-write-decision-rules.rule-not-enabled
 */
const ruleNotEnabledSendsNothing = Effect.gen(function* test() {
  const run = yield* lintTask("", {});
  strictEqual(run.status, PASSED, outputOf(run));
  deepStrictEqual(decisionLines(run), []);
  const requests = yield* loggedRequests;
  deepStrictEqual(requests, []);
});

layer(nodeServices, { excludeTestServices: true })("skill task: write-decision-rules", (it) => {
  it.effect(
    "the skill's setup reports the failing file only",
    () => withMock(expectedSolution),
    TIMEOUT,
  );

  it.effect(
    "an API key in the plugin setup fails the run",
    () => withMock(keyInSetupIsRefused),
    TIMEOUT,
  );

  it.effect(
    "a rule that is not turned on sends no request",
    () => withMock(ruleNotEnabledSendsNothing),
    TIMEOUT,
  );
});
