import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { findingLines, outputOf } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { no, yes, answering } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, Order, Record as Rec, String as Str, pipe } from "effect";

import { defineDecisionRule } from "./index.ts";

/** @hime5 oxlint-plugin-decision.test.project.call-rule */
const callRule = defineDecisionRule({
  id: "any-call",
  target: "call",
  question: "Does this call write personal data to a log?",
  cutoffOffset: -0.1,
});

/** @hime5 oxlint-plugin-decision.test.project.log-line */
const LOG_LINE = "console.log(user.email, user.phone);\n";

/** @hime5 oxlint-plugin-decision.test.project.rows */
const ROWS = 30;

const saysYes = answering(yes);

const askedTwins = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(answering(no));
  const text = "first();\nf<T>(x);\nlast();\n";
  const files = { "same.js": text, "same.ts": text };
  const run = yield* lintOnce({ files, setup: { rules: [callRule] }, env });
  strictEqual(run.exit, "passed", outputOf(run));
  const received = yield* requests;
  const snippets = pipe(
    received,
    Arr.flatMap(({ state }) => Rec.values(state.snippets)),
    Arr.dedupe,
    (all) => Arr.sort(all, Order.String),
  );
  deepStrictEqual(snippets, ["f<T>(x)", "first()", "last()"]);
});

const uncapped = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(saysYes);
  const rows = pipe(
    Arr.makeBy(ROWS, (row) => `console.log("row ${String(row)}", user.email, user.phone);`),
    Arr.join("\n"),
  );
  const files = { "rows.js": `${rows}\n` };
  const run = yield* lintOnce({ files, setup: { rules: [callRule] }, env });
  const received = yield* requests;
  deepStrictEqual(
    pipe(
      received,
      Arr.map(({ asked }) => asked.length),
    ),
    [ROWS],
  );
  strictEqual(findingLines(run).length, ROWS);
  strictEqual(run.exit, "failed");
});

const modelsAsked = (
  requests: Effect.Success<ReturnType<typeof fakeProvider>>["requests"],
): Effect.Effect<readonly string[]> =>
  requests.pipe(
    Effect.map(Arr.map(({ model }) => model)),
    Effect.map((models) => Arr.sort(models, Order.String)),
  );

const perModel = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(saysYes);
  const setup = { model: ["typesafe/jev-latest", "typesafe/jev-1.14.0"], rules: [callRule] };
  const run = yield* lintOnce({ files: { "log.js": LOG_LINE }, setup, env });
  const models = yield* modelsAsked(requests);
  deepStrictEqual(models, ["jev-1.14.0", "jev-latest"]);
  deepStrictEqual(
    pipe(
      findingLines(run),
      Arr.map((line) => Str.replace(/ answered.*/u, "")(line)),
    ),
    ["log.js:1:1: [any-call] typesafe/jev-latest", "log.js:1:1: [any-call] typesafe/jev-1.14.0"],
  );
});

const ruleModel = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(saysYes);
  const setup = {
    model: "typesafe/jev-latest",
    rules: [{ ...callRule, model: "typesafe/jev-1.14.0" }],
  };
  yield* lintOnce({ files: { "log.js": LOG_LINE }, setup, env });
  const models = yield* modelsAsked(requests);
  deepStrictEqual(models, ["jev-1.14.0"]);
});

/** @hime5 oxlint-plugin-decision.test.project.around */
const AROUND =
  "const before = 1;\nfunction handler() {\n  console.log(user.email, user.phone);\n}\n";

/** @hime5 oxlint-plugin-decision.test.project.around-lines */
const AROUND_LINES = "L2| function handler() {\nL3|   console.log(user.email, user.phone);\nL4| }";

const contextSent = Effect.fn(function* contextSent(context: object, source: string) {
  const { env, requests } = yield* fakeProvider(saysYes);
  const setup = { rules: [{ ...callRule, context }] };
  yield* lintOnce({ files: { "log.js": source }, setup, env });
  const received = yield* requests;
  return pipe(
    received,
    Arr.map(({ state }) => state.contexts ?? {}),
  );
});

const contexts = Effect.fn(function* test() {
  const node = yield* contextSent({ scope: "node" }, AROUND);
  const around = { scope: "lines", before: 1, after: 1 };
  const lines = yield* contextSent(around, AROUND);
  const enclosing = yield* contextSent({ scope: "enclosing", kind: "function" }, AROUND);
  const file = yield* contextSent({ scope: "file" }, AROUND);
  const otherNewlines = yield* contextSent(around, Str.replaceAll("\n", "\r")(AROUND));
  deepStrictEqual(
    { node, lines, enclosing, file, otherNewlines },
    {
      node: [{}],
      lines: [{ c0: AROUND_LINES }],
      enclosing: [{ c0: "function handler() {\n  console.log(user.email, user.phone);\n}" }],
      file: [{ c0: AROUND }],
      otherNewlines: [{ c0: AROUND_LINES }],
    },
  );
});

layer(nodeServices, { excludeTestServices: true })("linting a project", (it) => {
  it.effect("asks about the match that only one parse of the same text has", askedTwins);

  it.effect("sends every match in a file without a cap", uncapped);

  it.effect("reports each model's yes as its own diagnostic, one request per model", perModel);

  it.effect("lets a rule override the default model", ruleModel);

  it.effect("sends the source a rule's context scope asks for", contexts);
});
