import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/node-repo/text";
import { Array as Arr, Effect, Option, Order, String as Str, pipe } from "effect";

import type { RuleContext } from "#/decision/index.ts";

import {
  FAILED,
  PASSED,
  TIMEOUT,
  callRule,
  lintProject,
  modelOf,
  outputOf,
  questionCount,
  withMock,
} from "./fixtures.test.support.ts";
import { loggedRequests } from "./mock-typesafe.test.support.ts";
import type { LoggedRequest } from "./mock-typesafe.test.support.ts";
import { decisionLines, mockEnv } from "./oxlint.test.support.ts";
import type { Services, TestError } from "./oxlint.test.support.ts";

/**
 * Lines of surrounding source asked for before and after a match by a lines context.
 * @hime5 oxlint-plugin-decision.test.project.one
 */
const ONE = 1;

/**
 * Number of personal-data log calls in one file, all of which must be sent in a single request.
 * @hime5 oxlint-plugin-decision.test.project.rows
 */
const ROWS = 30;

/**
 * File with a single personal-data log call, giving one match per rule and model.
 * @hime5 oxlint-plugin-decision.test.project.log-line
 */
const LOG_LINE = "console.log(user.email, user.phone);\n";

/**
 * Source with a log call inside a function between other lines, from which each context scope takes
 * its slice.
 * @hime5 oxlint-plugin-decision.test.project.around
 */
const AROUND =
  "const before = 1;\nfunction handler() {\n  console.log(user.email, user.phone);\n}\n";

/**
 * Checks that a JavaScript and a TypeScript file with the same text are both asked, since only one
 * parse has the generic call.
 * @hime5 oxlint-plugin-decision.test.project.asked-twins
 */
const askedTwins = Effect.gen(function* test() {
  const text = "first();\nf<T>(x);\nlast();\n";
  const env = yield* mockEnv("test-key");
  const run = yield* lintProject({
    files: { "same.js": text, "same.ts": text },
    options: { rules: [callRule] },
    env,
  });
  strictEqual(run.status, PASSED, outputOf(run));
  const requests = yield* loggedRequests;
  const sent = pipe(
    requests,
    Arr.map(({ body }) => toJson(body)),
    Arr.join("\n"),
  );
  assertInclude(sent, "f<T>(x)");
});

/**
 * Checks that every match in a large file goes into one request and each is reported, without a
 * cap.
 * @hime5 oxlint-plugin-decision.test.project.uncapped
 */
const uncapped = Effect.gen(function* test() {
  const rows = pipe(
    Arr.replicate('console.log("row", user.email, user.phone);', ROWS),
    Arr.join("\n"),
  );
  const env = yield* mockEnv("test-key");
  const run = yield* lintProject({
    files: { "rows.js": `${rows}\n` },
    options: { rules: [callRule] },
    env,
  });
  const requests = yield* loggedRequests;
  deepStrictEqual(
    pipe(
      requests,
      Arr.map((request) => questionCount(request)),
    ),
    [ROWS],
  );
  strictEqual(decisionLines(run).length, ROWS);
  strictEqual(run.status, FAILED);
});

/**
 * Lists the model of each logged request in sorted order, for comparing without depending on
 * request order.
 */
const sortedModels = (requests: readonly LoggedRequest[]): readonly string[] =>
  pipe(
    requests,
    Arr.map((request) => modelOf(request)),
    (sorted) => Arr.sort(sorted, Order.String),
  );

/**
 * Checks that each listed model gets its own request and reports its yes as its own diagnostic.
 * @hime5 oxlint-plugin-decision.test.project.per-model
 */
const perModel = Effect.gen(function* test() {
  const env = yield* mockEnv("test-key");
  const run = yield* lintProject({
    files: { "log.js": LOG_LINE },
    options: { model: ["typesafe/jev-latest", "typesafe/jev-1.2"], rules: [callRule] },
    env,
  });
  const requests = yield* loggedRequests;
  deepStrictEqual(sortedModels(requests), ["jev-1.2", "jev-latest"]);
  deepStrictEqual(
    pipe(
      decisionLines(run),
      Arr.map((line) => Str.replace(/ answered.*/u, "")(line)),
    ),
    ["log.js:1:1: [any-call] typesafe/mock-decider", "log.js:1:1: [any-call] typesafe/mock-second"],
  );
});

/**
 * Checks that a model set on a rule replaces the plugin's default model.
 * @hime5 oxlint-plugin-decision.test.project.rule-model
 */
const ruleModel = Effect.gen(function* test() {
  const env = yield* mockEnv("test-key");
  yield* lintProject({
    files: { "log.js": LOG_LINE },
    options: { model: "typesafe/jev-latest", rules: [{ ...callRule, model: "typesafe/jev-1.2" }] },
    env,
  });
  const requests = yield* loggedRequests;
  deepStrictEqual(sortedModels(requests), ["jev-1.2"]);
});

/**
 * Lints a source with a given context scope on the call rule and returns the context text sent for
 * the first snippet.
 */
const contextFor = (
  context: RuleContext,
  source = AROUND,
): Effect.Effect<Option.Option<string>, TestError, Services> =>
  withMock(
    Effect.gen(function* ask() {
      const env = yield* mockEnv("test-key");
      yield* lintProject({
        files: { "log.js": source },
        options: { rules: [{ ...callRule, context }] },
        env,
      });
      const requests = yield* loggedRequests;
      return Arr.head(requests).pipe(
        Option.flatMap(({ body }) => Option.fromUndefinedOr(body.state.contexts)),
        Option.flatMap((contexts) => Option.fromUndefinedOr(contexts["s0"])),
      );
    }),
  );

/**
 * Checks the source each context scope sends: none for node, numbered lines, the enclosing function
 * or the whole file, with carriage returns handled.
 * @hime5 oxlint-plugin-decision.test.project.contexts
 */
const contexts = Effect.gen(function* test() {
  const context = yield* contextFor({ scope: "node" });
  deepStrictEqual(context, Option.none());
  const context2 = yield* contextFor({ scope: "lines", before: ONE, after: ONE });
  deepStrictEqual(
    context2,
    Option.some("L2| function handler() {\nL3|   console.log(user.email, user.phone);\nL4| }"),
  );
  const context3 = yield* contextFor({ scope: "enclosing", kind: "function" });
  deepStrictEqual(
    context3,
    Option.some("function handler() {\n  console.log(user.email, user.phone);\n}"),
  );
  const context4 = yield* contextFor({ scope: "file" });
  deepStrictEqual(context4, Option.some(AROUND));
  const context5 = yield* contextFor(
    { scope: "lines", before: ONE, after: ONE },
    Str.replaceAll("\n", "\r")(AROUND),
  );
  deepStrictEqual(
    context5,
    Option.some("L2| function handler() {\nL3|   console.log(user.email, user.phone);\nL4| }"),
  );
});

layer(nodeServices, { excludeTestServices: true })("linting a project", (it) => {
  it.effect(
    "asks about the match that only one parse of the same text has",
    () => withMock(askedTwins),
    TIMEOUT,
  );

  it.effect("sends every match in a file without a cap", () => withMock(uncapped), TIMEOUT);

  it.effect(
    "reports each model's yes as its own diagnostic, one request per model",
    () => withMock(perModel),
    TIMEOUT,
  );

  it.effect("lets a rule override the default model", () => withMock(ruleModel), TIMEOUT);

  it.effect("sends the source a rule's context scope asks for", () => contexts, TIMEOUT);
});
