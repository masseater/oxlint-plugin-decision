import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import {
  assertInclude,
  deepStrictEqual,
  notDeepStrictEqual,
  strictEqual,
} from "@effect/vitest/utils";
import { findingLines, outputOf, placesIn } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, yes, yesIf } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, Order, Record as Rec, String as Str, pipe } from "effect";

import { CALL_RULE } from "./call-rule.test.fixture.ts";
import { defineDecisionRule } from "./index.ts";

/** @hime5 oxlint-plugin-decision.test.selection.function-rule */
const functionRule = defineDecisionRule({
  id: "any-function",
  target: "function",
  question: "Does this function log personal data?",
  cutoffOffset: -0.1,
});

const findsLogs = answering(({ snippet }) => yesIf(Str.includes("user.email")(snippet)));

/** @hime5 oxlint-plugin-decision.test.selection.statement-rule */
const STATEMENT_RULE = { id: "any-statement", question: "Does this code log?" };

const snippetsSent = Effect.fn(function* snippetsSent(name: string, text: string, rule: object) {
  const { env, requests } = yield* fakeProvider(findsLogs);
  const run = yield* lintOnce({ files: { [name]: text }, setup: { rules: [rule] }, env });
  const received = yield* requests;
  const snippets = pipe(
    received,
    Arr.flatMap(({ state }) => Rec.values(state.snippets)),
    (all) => Arr.sort(all, Order.String),
  );
  return { run, snippets };
});

/** @hime5 oxlint-plugin-decision.test.selection.named-source */
const NAMED = `function computeTotal() { return 1; }
const computeTax = () => 2;
const handlers = { computeFee() { return 3; } };
class Cart { computeSum() { return 4; } computeNet = () => 7; }
function save() { return 5; }
[1].map(() => 6);
`;

const byName = Effect.fn(function* test() {
  const rule = defineDecisionRule({
    ...functionRule,
    select: (_node, { name = "" }): boolean => /\bcompute/u.test(name),
  });
  const { run, snippets } = yield* snippetsSent("names.js", NAMED, rule);
  strictEqual(run.exit, "passed", outputOf(run));
  deepStrictEqual(snippets, [
    "computeFee() { return 3; }",
    "computeNet = () => 7;",
    "computeSum() { return 4; }",
    "computeTax = () => 2",
    "function computeTotal() { return 1; }",
  ]);
});

/** @hime5 oxlint-plugin-decision.test.selection.typed */
const TYPED = `const Card: React.FC<Props> = () => null;
const load = (async () => {}) satisfies Load;
const save = <Save>(() => {})!;
exports.find = function () {};
kept = () => 2;
class Door { accessor open = () => 1; }
let first : One = one;
let held!: Held;
const { left, right }: Sides = sides;
const [top]: Pair = pair;
declare function parse(text: string): Tree;
export function parse(text: number): Tree;
`;

const byTypedName = Effect.fn(function* test() {
  const rule = defineDecisionRule({
    ...functionRule,
    select: (_node, { name = "" }): boolean =>
      ["Card", "load", "save", "find", "kept", "open"].includes(name),
  });
  const { run, snippets } = yield* snippetsSent("typed.ts", TYPED, rule);
  strictEqual(run.exit, "passed", outputOf(run));
  deepStrictEqual(snippets, [
    "Card: React.FC<Props> = () => null",
    "accessor open = () => 1;",
    "exports.find = function () {}",
    "kept = () => 2",
    "load = (async () => {}) satisfies Load",
    "save = <Save>(() => {})!",
  ]);
});

const byTypedStatement = Effect.fn(function* test() {
  const rule = defineDecisionRule({
    ...STATEMENT_RULE,
    select: (_node, { name = "" }): boolean =>
      ["Card", "first", "held", "{ left, right }", "[top]", "parse"].includes(name),
  });
  const { snippets } = yield* snippetsSent("typed.ts", TYPED, rule);
  deepStrictEqual(snippets, [
    "const Card: React.FC<Props> = () => null;",
    "const [top]: Pair = pair;",
    "const { left, right }: Sides = sides;",
    "declare function parse(text: string): Tree;",
    "export function parse(text: number): Tree;",
    "let first : One = one;",
    "let held!: Held;",
  ]);
});

/** @hime5 oxlint-plugin-decision.test.selection.asserted-callees */
const ASSERTED_CALLEES = "(one as Run)(1);\n(two satisfies Run)(2);\n(<Run>three)(3);\nfour!(4);\n";

const byAssertedCallee = Effect.fn(function* test() {
  const rule = defineDecisionRule({
    ...CALL_RULE,
    select: (_node, { name = "" }): boolean =>
      ["one as Run", "two satisfies Run", "<Run>three", "four!"].includes(name),
  });
  const { snippets } = yield* snippetsSent("asserted.ts", ASSERTED_CALLEES, rule);
  deepStrictEqual(snippets, [
    "(<Run>three)(3)",
    "(one as Run)(1)",
    "(two satisfies Run)(2)",
    "four!(4)",
  ]);
});

const byCallee = Effect.fn(function* test() {
  const rule = defineDecisionRule({
    ...CALL_RULE,
    select: (node): boolean =>
      node.type === "CallExpression" &&
      node.callee.type === "MemberExpression" &&
      node.callee.object.type === "Identifier" &&
      node.callee.object.name === "console",
  });
  const calls = "const sent = console.log(user.email, user.phone);\nlogger.log(1);\nrun();\n";
  const { snippets } = yield* snippetsSent("calls.js", calls, rule);
  deepStrictEqual(snippets, ["console.log(user.email, user.phone)"]);
});

const byElement = Effect.fn(function* test() {
  const rule = defineDecisionRule({
    ...CALL_RULE,
    target: "jsx",
    select: (_node, { name = "" }): boolean => /[A-Z]/u.test(name),
  });
  const elements = "const a = <Button>Hi</Button>;\nconst b = <div>Hi</div>;\n";
  const { snippets } = yield* snippetsSent("view.jsx", elements, rule);
  deepStrictEqual(snippets, ["<Button>Hi</Button>"]);
});

/** @hime5 oxlint-plugin-decision.test.selection.commented-source */
const COMMENTED = `/** Logs the user. */
export function first() { console.log(user.email, user.phone); }

function second() { return 2; }
// Adds one.
// Always.
const third = (x) => x + 1;
`;

const withComment = Effect.fn(function* test() {
  const rule = { ...functionRule, context: { scope: "comment" }, message: "Short message." };
  const { run, snippets } = yield* snippetsSent("commented.js", COMMENTED, rule);
  deepStrictEqual(snippets, [
    "/** Logs the user. */\nexport function first() { console.log(user.email, user.phone); }",
    "// Adds one.\n// Always.\nconst third = (x) => x + 1",
  ]);
  deepStrictEqual(
    pipe(
      findingLines(run),
      Arr.map((line) => Str.replace(/^.*\): /u, "")(line)),
    ),
    ["Short message. [Error/decision(any-function)]"],
  );
});

/** @hime5 oxlint-plugin-decision.test.selection.statements */
const STATEMENTS = `"use strict";
import { one } from "./one.js";
import type { Two } from "./two.js";
export * from "./three.js";
export { one };
;
export const four = () => 4;
class Five {}
interface Six { readonly six: 6 }
export type Seven = 7;
enum Eight { One }
namespace Nine { export const nine = 9; }
export default function ten() {}
export default one;
import Twelve = Nine.Twelve;
export import Thirteen = Nine.Thirteen;
export as namespace Fourteen;
if (one) { four(); }
@Eleventh()
export class Eleven {}
run();
await run();
one.two = 1;
"not a directive";
`;

/** @hime5 oxlint-plugin-decision.test.selection.asked-statements */
const ASKED_STATEMENTS: readonly string[] = [
  '"not a directive";',
  "@Eleventh()\nexport class Eleven {}",
  "await run();",
  "class Five {}",
  "enum Eight { One }",
  "export const four = () => 4;",
  "export default function ten() {}",
  "export type Seven = 7;",
  "if (one) { four(); }",
  "interface Six { readonly six: 6 }",
  "namespace Nine { export const nine = 9; }",
  "one.two = 1;",
  "run();",
];

/** @hime5 oxlint-plugin-decision.test.selection.unnamed-statements */
const UNNAMED_STATEMENTS: ReadonlySet<string> = new Set([
  '"not a directive";',
  "await run();",
  "if (one) { four(); }",
  "one.two = 1;",
  "run();",
]);

const byStatement = Effect.fn(function* test() {
  const { run, snippets } = yield* snippetsSent("statements.ts", STATEMENTS, STATEMENT_RULE);
  strictEqual(run.exit, "passed", outputOf(run));
  deepStrictEqual(snippets, ASKED_STATEMENTS);
});

const byStatementName = Effect.fn(function* test() {
  const rule = defineDecisionRule({
    ...STATEMENT_RULE,
    select: (_node, { name = "" }): boolean =>
      ["four", "Five", "Six", "Seven", "Eight", "Nine", "ten", "Eleven"].includes(name),
  });
  const { snippets } = yield* snippetsSent("statements.ts", STATEMENTS, rule);
  deepStrictEqual(
    snippets,
    pipe(
      ASKED_STATEMENTS,
      Arr.filter((code) => !UNNAMED_STATEMENTS.has(code)),
    ),
  );
});

/** @hime5 oxlint-plugin-decision.test.selection.exported-values */
const EXPORTED_VALUES = [
  { source: "export default { one: 1 };", isAsked: true },
  { source: "export default make(1);", isAsked: true },
  { source: "export default new Shop();", isAsked: true },
  { source: "export default <Card />;", isAsked: true },
  { source: "export default () => 1;", isAsked: true },
  { source: "export default one.two;", isAsked: true },
  { source: "export default one satisfies One;", isAsked: false },
  { source: "export default one as unknown as One;", isAsked: false },
  { source: "export default one!;", isAsked: false },
  { source: "export = one as One;", isAsked: false },
  { source: "export = make(1);", isAsked: true },
] as const;

const exportedValue = Effect.fn(function* test({
  source,
  isAsked,
}: (typeof EXPORTED_VALUES)[number]) {
  const file = `${source}\n`;
  const every = yield* snippetsSent("value.tsx", file, STATEMENT_RULE);
  const rule = defineDecisionRule({
    ...STATEMENT_RULE,
    select: (_node, { name = "" }): boolean => name !== "",
  });
  const named = yield* snippetsSent("value.tsx", file, rule);
  deepStrictEqual(
    { every: every.snippets, named: named.snippets },
    {
      every: pipe(
        [source],
        Arr.filter(() => isAsked),
      ),
      named: [],
    },
  );
});

const refusesNonFunction = Effect.fn(function* test() {
  const run = yield* lintOnce({
    files: { "pass.js": "ok();\n" },
    setup: { rules: [{ ...CALL_RULE, select: "console" }] },
    env: {},
    format: "default",
  });
  notDeepStrictEqual(run.exit, "passed");
  assertInclude(outputOf(run), `invalid rule "${CALL_RULE.id}": Expected a function`);
  assertInclude(outputOf(run), 'at ["select"]');
});

/** @hime5 oxlint-plugin-decision.test.selection.whole-names */
const WHOLE_NAMES = [
  { target: "call", source: "console.log(1);\nlogger.log(2);\nlog(3);\n", asked: "console.log(1)" },
  {
    target: "jsx",
    source: "const a = <Dialog.Title>Hi</Dialog.Title>;\nconst b = <Title>Hi</Title>;\n",
    asked: "<Dialog.Title>Hi</Dialog.Title>",
  },
  {
    target: "statement",
    source: "const a = 1, b = 2;\nconst c = 3;\n",
    asked: "const a = 1, b = 2;",
  },
] as const;

const byWholeName = Effect.fn(function* test({
  target,
  source,
  asked,
}: (typeof WHOLE_NAMES)[number]) {
  const rule = defineDecisionRule({
    ...CALL_RULE,
    target,
    select: (_node, { name = "" }): boolean => ["console.log", "Dialog.Title", "a"].includes(name),
  });
  const { snippets } = yield* snippetsSent("names.jsx", source, rule);
  deepStrictEqual(snippets, [asked]);
});

const withoutConstructors = Effect.fn(function* test() {
  const { snippets } = yield* snippetsSent("shop.js", "new Shop(1);\nrun();\n", CALL_RULE);
  deepStrictEqual(snippets, ["run()"]);
});

/** @hime5 oxlint-plugin-decision.test.selection.files-with-nothing */
const FILES_WITH_NOTHING = {
  "blank.ts": "\n  \n",
  "card.vue": '<script src="./card.ts"></script>\n',
  "empty.ts": "",
  "words.ts": "// Only words.\n",
};

const withoutBlankFiles = Effect.fn(function* test() {
  const { env, asked } = yield* fakeProvider(answering(yes));
  const rule = { ...CALL_RULE, target: "file", letTheModelReadTheWholeFile: true };
  const run = yield* lintOnce({ files: FILES_WITH_NOTHING, setup: { rules: [rule] }, env });
  const snippets = yield* asked.pipe(Effect.map(Arr.map(({ snippet }) => snippet)));
  deepStrictEqual(
    { snippets, places: placesIn(run) },
    { snippets: ["// Only words.\n"], places: ["words.ts:1:1"] },
    outputOf(run),
  );
});

layer(nodeServices, { excludeTestServices: true })("the documented target", (it) => {
  it.effect.each(WHOLE_NAMES)("$target gives the selector the whole name", byWholeName);

  it.effect("call leaves out what new constructs", withoutConstructors);

  it.effect("file leaves out files and script blocks without text", withoutBlankFiles);
});

layer(nodeServices, { excludeTestServices: true })("choosing what to ask about", (it) => {
  it.effect("asks only about functions the selector picks by name", byName);

  it.effect("names a function without its type, however it is stored", byTypedName);

  it.effect("names a callee with the type it is asserted to have", byAssertedCallee);

  it.effect("names a statement without the type of what it declares", byTypedStatement);

  it.effect("asks only about calls the selector picks from the AST", byCallee);

  it.effect("asks only about elements the selector picks by tag", byElement);

  it.effect("asks about each statement of the file without a target", byStatement);

  it.effect("tells the selector the name that a statement declares", byStatementName);

  it.effect("sends the comment above a match and skips matches without one", withComment);

  it.effect("refuses a select that is not a function", refusesNonFunction);
});

layer(nodeServices, { excludeTestServices: true })("a statement that exports a value", (it) => {
  it.effect.each(EXPORTED_VALUES)(
    "has no name and is asked about when it holds code ($source)",
    exportedValue,
  );
});
