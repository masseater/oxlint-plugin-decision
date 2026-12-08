import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, Order, Record as Rec, String as Str, pipe } from "effect";

import type { DecisionRule } from "#/decision/index.ts";

import {
  PASSED,
  TIMEOUT,
  callRule,
  lintProject,
  outputOf,
  withMock,
} from "./fixtures.test.support.ts";
import { loggedRequests } from "./mock-typesafe.test.support.ts";
import { decisionLines, mockEnv } from "./oxlint.test.support.ts";

/**
 * Rule option that gives select a string instead of a predicate, so the plugin must refuse the
 * configuration.
 * @hime5 oxlint-plugin-decision.test.selection.string-select
 */
const STRING_SELECT: object = { select: "console" };

/**
 * Decision rule asking about every function, which the cases narrow with their own selector or
 * context.
 * @hime5 oxlint-plugin-decision.test.selection.function-rule
 */
const functionRule: DecisionRule = {
  id: "any-function",
  target: "function",
  question: "Does this function log personal data?",
  cutoff: 0.8,
};

/**
 * Source holding functions, arrows, methods and an anonymous callback, only some starting with
 * compute, to check selection by name.
 * @hime5 oxlint-plugin-decision.test.selection.named-source
 */
const NAMED = pipe(
  [
    "function computeTotal() { return 1; }",
    "const computeTax = () => 2;",
    "const handlers = { computeFee() { return 3; } };",
    "class Cart { computeSum() { return 4; } }",
    "function save() { return 5; }",
    "[1].map(() => 6);",
    "",
  ],
  Arr.join("\n"),
);

/**
 * Source where some functions have a block or line comment above them and one has none, to check
 * that comment context is sent and uncommented matches are skipped.
 * @hime5 oxlint-plugin-decision.test.selection.commented-source
 */
const COMMENTED = pipe(
  [
    "/** Logs the user. */",
    "export function first() { console.log(user.email, user.phone); }",
    "",
    "function second() { return 2; }",
    "// Adds one.",
    "// Always.",
    "const third = (x) => x + 1;",
    "",
  ],
  Arr.join("\n"),
);

/**
 * Code snippets the mock model received, sorted so a case can compare what was asked about.
 * @hime5 oxlint-plugin-decision.test.selection.sent-snippets
 */
const sentSnippets = loggedRequests.pipe(
  Effect.map((requests) =>
    pipe(
      requests,
      Arr.flatMap(({ body }) => Rec.values(body.state.snippets)),
      (sorted) => Arr.sort(sorted, Order.String),
    ),
  ),
);

/**
 * Checks that a selector reading the function name sends only the compute functions to the model.
 * @hime5 oxlint-plugin-decision.test.selection.by-name
 */
const byName = Effect.gen(function* test() {
  const env = yield* mockEnv("test-key");
  const run = yield* lintProject({
    files: { "names.js": NAMED },
    options: {
      rules: [
        {
          ...functionRule,
          select: (_node, { name = "" }): boolean => /\bcompute/u.test(name),
        },
      ],
    },
    env,
  });
  strictEqual(run.status, PASSED, outputOf(run));
  const snippets = yield* sentSnippets;
  deepStrictEqual(snippets, [
    "computeFee() { return 3; }",
    "computeSum() { return 4; }",
    "computeTax = () => 2",
    "function computeTotal() { return 1; }",
  ]);
});

/**
 * Checks that a selector inspecting the call AST sends only console calls to the model.
 * @hime5 oxlint-plugin-decision.test.selection.by-callee
 */
const byCallee = Effect.gen(function* test() {
  const env = yield* mockEnv("test-key");
  yield* lintProject({
    files: { "calls.js": "console.log(user.email, user.phone);\nlogger.log(1);\nrun();\n" },
    options: {
      rules: [
        {
          ...callRule,
          select: (node): boolean =>
            node.type === "CallExpression" &&
            node.callee.type === "MemberExpression" &&
            node.callee.object.type === "Identifier" &&
            node.callee.object.name === "console",
        },
      ],
    },
    env,
  });
  const snippets = yield* sentSnippets;
  deepStrictEqual(snippets, ["console.log(user.email, user.phone)"]);
});

/**
 * Checks that a selector on JSX elements sends only capitalized components to the model.
 * @hime5 oxlint-plugin-decision.test.selection.by-element
 */
const byElement = Effect.gen(function* test() {
  const env = yield* mockEnv("test-key");
  yield* lintProject({
    files: { "view.jsx": "const a = <Button>Hi</Button>;\nconst b = <div>Hi</div>;\n" },
    options: {
      rules: [
        {
          ...callRule,
          target: "jsx",
          select: (_node, { name = "" }): boolean => /[A-Z]/u.test(name),
        },
      ],
    },
    env,
  });
  const snippets = yield* sentSnippets;
  deepStrictEqual(snippets, ["<Button>Hi</Button>"]);
});

/**
 * Checks that comment scope sends the comment together with the match, skips matches without one,
 * and reports the rule's own message.
 * @hime5 oxlint-plugin-decision.test.selection.with-comment
 */
const withComment = Effect.gen(function* test() {
  const env = yield* mockEnv("test-key");
  const run = yield* lintProject({
    files: { "commented.js": COMMENTED },
    options: {
      rules: [{ ...functionRule, context: { scope: "comment" }, message: "Short message." }],
    },
    env,
  });
  const snippets = yield* sentSnippets;
  deepStrictEqual(snippets, [
    "/** Logs the user. */\nexport function first() { console.log(user.email, user.phone); }",
    "// Adds one.\n// Always.\nconst third = (x) => x + 1",
  ]);
  deepStrictEqual(
    pipe(
      decisionLines(run),
      Arr.map((line) => Str.replace(/^.*\): /u, "")(line)),
    ),
    ["Short message. [Error/decision(any-function)]"],
  );
});

/**
 * Checks that a lint run fails and names select when select is not a function.
 * @hime5 oxlint-plugin-decision.test.selection.refuses-non-function
 */
const refusesNonFunction = Effect.gen(function* test() {
  const run = yield* lintProject({
    files: { "pass.js": "ok();\n" },
    options: { rules: [{ ...callRule, ...STRING_SELECT }] },
    env: {},
    format: "default",
  });
  strictEqual(run.status === PASSED, false);
  assertInclude(outputOf(run), "select");
});

layer(nodeServices, { excludeTestServices: true })("choosing what to ask about", (it) => {
  it.effect(
    "asks only about functions the selector picks by name",
    () => withMock(byName),
    TIMEOUT,
  );

  it.effect(
    "asks only about calls the selector picks from the AST",
    () => withMock(byCallee),
    TIMEOUT,
  );

  it.effect(
    "asks only about elements the selector picks by tag",
    () => withMock(byElement),
    TIMEOUT,
  );

  it.effect(
    "sends the comment above a match and skips matches without one",
    () => withMock(withComment),
    TIMEOUT,
  );

  it.effect("refuses a select that is not a function", () => refusesNonFunction, TIMEOUT);
});
