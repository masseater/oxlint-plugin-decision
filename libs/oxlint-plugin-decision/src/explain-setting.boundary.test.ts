import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual } from "@effect/vitest/utils";
import { lint, lintOnce, makeProject } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, lineWith, yesIf } from "@r_masseater/oxlint-trial/replies";
import { Effect, String as Str } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.explain-setting.source */
const SOURCE = "const user = load();\n\nlog(user,\n  user.email);\nfree();\n";

/** @hime5 oxlint-plugin-decision.test.explain-setting.rules */
const RULES = [
  {
    id: "leaks",
    target: "file",
    letTheModelReadTheWholeFile: true,
    question: "Does this file leak?",
    location: { question: "Select the leak." },
  },
  { ...LOG_RULE, letTheModelReadTheWholeFile: true, context: { scope: "file" } },
];

const answersMost = answering((asked) => {
  if (asked.type === "choice") {
    const choice = lineWith(asked, "log(");
    return { type: "choice", choice, probabilities: { [choice]: 0.95, unknown: 0.05 } };
  }
  if (asked.snippet === "load()") {
    return { type: "refusal" };
  }
  if (asked.snippet === "free()") {
    return { type: "noul", noul: 0.8973 };
  }
  return yesIf(Str.includes("log(")(asked.snippet));
}, "decider");

/** @hime5 oxlint-plugin-decision.test.explain-setting.as-text */
const AS_TEXT = `oxlint-plugin-decision explain: a.js:3:1 [leaks] typesafe/jev-latest (served typesafe/decider) cached=no 0ms
  state: 55 chars "const user = load(); log(user, user.email); free();"
  s0: yes=0.95
    Consider only snippet "s0" in state.snippets. Does this file leak?
  s0_location: L3=0.95 unknown=0.05
    Consider only the numbered source in state.snippets.s0. If it violates this rule, select the line (or range containing that line) to annotate. Rule: Does this file leak? Location: Select the leak. If multiple violations exist, select the earliest one. Select unknown if no violation exists or its location is unclear.
  verdict: yes 0.95, cutoff 0.9, reported
oxlint-plugin-decision explain: a.js:1:14 [logs] typesafe/jev-latest 0ms
  state: 6 chars "load()"
  s0: (no answer)
    Consider only snippet "s0" in state.snippets. state.contexts.c0 shows the source around it; use it only to understand the snippet. Does this call log?
  verdict: error: refused to answer, not reported
oxlint-plugin-decision explain: a.js:3:1 [logs] typesafe/jev-latest (served typesafe/decider) cached=no 0ms
  state: 23 chars "log(user, user.email)"
  s0: yes=0.95
    Consider only snippet "s0" in state.snippets. state.contexts.c0 shows the source around it; use it only to understand the snippet. Does this call log?
  verdict: yes 0.95, cutoff 0.9, reported
oxlint-plugin-decision explain: a.js:5:1 [logs] typesafe/jev-latest (served typesafe/decider) cached=no 0ms
  state: 6 chars "free()"
  s0: yes=0.8973
    Consider only snippet "s0" in state.snippets. state.contexts.c0 shows the source around it; use it only to understand the snippet. Does this call log?
  verdict: yes 0.8973, cutoff 0.9, not reported
`;

const explainedWith = Effect.fn(function* explainedWith(
  how: { readonly option?: unknown; readonly settings?: object },
  variables: Readonly<Record<string, string>>,
) {
  const { env } = yield* fakeProvider(answersMost);
  const { option = false, settings = {} } = how;
  const run = yield* lintOnce({
    files: { "a.js": SOURCE },
    setup: { explain: option, rules: RULES },
    settings: { decision: settings },
    env: { ...env, ...variables },
  });
  return run.stderr;
});

const printsText = Effect.fn(function* test() {
  const printed = yield* explainedWith({ option: "text" }, {});
  const [records] = Str.split(printed, "oxlint-plugin-decision: ");
  deepStrictEqual(Str.replaceAll(/\d+ms/gu, "0ms")(records), AS_TEXT);
});

const saysSaved = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(answersMost);
  const cwd = yield* makeProject({
    files: { "a.js": SOURCE },
    setup: { explain: "text", rules: [LOG_RULE] },
  });
  yield* lint(cwd, { env });
  const { stderr } = yield* lint(cwd, { env });
  assertInclude(stderr, "a.js:3:1 [logs] typesafe/jev-latest (served typesafe/decider) cached=yes");
});

const formOf = (printed: string): string => {
  if (Str.includes("oxlint-plugin-decision explain: a.js")(printed)) {
    return "text";
  }
  if (Str.includes('{"file":"a.js"')(printed)) {
    return "json";
  }
  return "nothing";
};

/** @hime5 oxlint-plugin-decision.test.explain-setting.choices */
const CHOICES = [
  { name: "the option is json", how: { option: "json" }, env: {}, form: "json" },
  { name: "the option is true", how: { option: true }, env: {}, form: "text" },
  {
    name: "a setting is json and the option is text",
    how: { option: "text", settings: { explain: "json" } },
    env: {},
    form: "json",
  },
  {
    name: "a setting is false and the option is text",
    how: { option: "text", settings: { explain: false } },
    env: {},
    form: "nothing",
  },
  { name: "the variable is 1", how: {}, env: { OXLINT_DECISION_EXPLAIN: "1" }, form: "text" },
  { name: "the variable is JSON", how: {}, env: { OXLINT_DECISION_EXPLAIN: "JSON" }, form: "json" },
  {
    name: "the variable is text and the option is json",
    how: { option: "json" },
    env: { OXLINT_DECISION_EXPLAIN: "text" },
    form: "text",
  },
  {
    name: "the variable is empty and the option is json",
    how: { option: "json" },
    env: { OXLINT_DECISION_EXPLAIN: "" },
    form: "json",
  },
] as const;

const printsTheForm = Effect.fn(function* test({ how, env, form }: (typeof CHOICES)[number]) {
  const printed = yield* explainedWith(how, env);
  deepStrictEqual(formOf(printed), form, printed);
});

const turnedOff = Effect.fn(function* test(value: string) {
  const how = { settings: { explain: "json" } };
  const printed = yield* explainedWith(how, { OXLINT_DECISION_EXPLAIN: value });
  deepStrictEqual(formOf(printed), "nothing", printed);
});

layer(nodeServices, { excludeTestServices: true })("explain output", (it) => {
  it.effect("as text shows the place, the state, each question and the verdict", printsText);

  it.effect("as text says when the answers were saved", saysSaved);

  it.effect.each(CHOICES)("is $form when $name", printsTheForm);

  it.effect.each(["0", "false", "off", "no", "OFF"])(
    "is nothing when the variable is %s and a setting is json",
    turnedOff,
  );
});
