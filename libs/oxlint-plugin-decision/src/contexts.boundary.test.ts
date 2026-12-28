import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { outputOf } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, no } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, pipe } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.contexts.many-lines */
const MANY_LINES = `// 1
// 2
// 3
// 4
// 5
// 6
log(
);
// 9
// 10
// 11
// 12
// 13
// 14`;

/** @hime5 oxlint-plugin-decision.test.contexts.block */
const BLOCK = "{ log(1); }";

/** @hime5 oxlint-plugin-decision.test.contexts.class */
const CLASS = `class Shop { static { if (open) ${BLOCK} } }`;

/** @hime5 oxlint-plugin-decision.test.contexts.function */
const ARROW = `() => { return ${CLASS}; }`;

/** @hime5 oxlint-plugin-decision.test.contexts.in-function */
const IN_FUNCTION = "function shop() { class Cart { total = log(1); } }";

/** @hime5 oxlint-plugin-decision.test.contexts.outside */
const OUTSIDE = "// Opens.\nopen;\nlog(1);\n";

/** @hime5 oxlint-plugin-decision.test.contexts.cases */
const CASES = [
  {
    name: "5 lines before and after by default",
    source: MANY_LINES,
    context: { scope: "lines" },
    sent: "L2| // 2\nL3| // 3\nL4| // 4\nL5| // 5\nL6| // 6\nL7| log(\nL8| );\nL9| // 9\nL10| // 10\nL11| // 11\nL12| // 12\nL13| // 13",
  },
  {
    name: "no line on either side",
    source: MANY_LINES,
    context: { scope: "lines", before: 0, after: 0 },
    sent: "L7| log(\nL8| );",
  },
  {
    name: "the lines up to both ends of the file",
    source: "open;\nlog(1);\nclose;",
    context: { scope: "lines", before: 9, after: 9 },
    sent: "L1| open;\nL2| log(1);\nL3| close;",
  },
  {
    name: "the nearest function",
    source: `export const make = ${ARROW};\n`,
    context: { scope: "enclosing", kind: "function" },
    sent: ARROW,
  },
  {
    name: "the nearest class",
    source: `const make = ${ARROW};\n`,
    context: { scope: "enclosing", kind: "class" },
    sent: CLASS,
  },
  {
    name: "the nearest class expression",
    source: "const Shop = class { total = log(1); };\n",
    context: { scope: "enclosing", kind: "class" },
    sent: "class { total = log(1); }",
  },
  {
    name: "the nearest block",
    source: `const make = ${ARROW};\n`,
    context: { scope: "enclosing", kind: "block" },
    sent: BLOCK,
  },
  {
    name: "a static block of a class",
    source: "class Shop { static { log(1); } }\n",
    context: { scope: "enclosing", kind: "block" },
    sent: "static { log(1); }",
  },
  {
    name: "a function declaration beyond a class",
    source: `${IN_FUNCTION}\n`,
    context: { scope: "enclosing", kind: "function" },
    sent: IN_FUNCTION,
  },
  {
    name: "the whole file outside every function",
    source: OUTSIDE,
    context: { scope: "enclosing", kind: "function" },
    sent: OUTSIDE,
  },
  {
    name: "the whole file outside every class",
    source: OUTSIDE,
    context: { scope: "enclosing", kind: "class" },
    sent: OUTSIDE,
  },
  {
    name: "the whole file outside every block",
    source: OUTSIDE,
    context: { scope: "enclosing", kind: "block" },
    sent: OUTSIDE,
  },
] as const;

const showsTheSource = Effect.fn(function* test({ source, context, sent }: (typeof CASES)[number]) {
  const { env, requests } = yield* fakeProvider(answering(no));
  const setup = { rules: [{ ...LOG_RULE, context }] };
  const run = yield* lintOnce({ files: { "a.js": source }, setup, env });
  const received = yield* requests;
  deepStrictEqual(
    pipe(
      received,
      Arr.map(({ state }) => state.contexts),
    ),
    [{ c0: sent }],
    outputOf(run),
  );
});

layer(nodeServices, { excludeTestServices: true })("the context of a match", (it) => {
  it.effect.each(CASES)("is $name", showsTheSource);
});
