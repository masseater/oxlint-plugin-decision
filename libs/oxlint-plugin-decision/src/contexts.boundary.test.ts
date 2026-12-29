import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { outputOf } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, no } from "@r_masseater/oxlint-trial/replies";
import { groupsOf } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Option, Order, Record as Rec, String as Str, pipe } from "effect";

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

/** @hime5 oxlint-plugin-decision.test.contexts.many-terms */
const MANY_TERMS = 2000;

/** @hime5 oxlint-plugin-decision.test.contexts.long-sum */
const LONG_SUM = `log(1)${Str.repeat(MANY_TERMS)(" + 1")};`;

/** @hime5 oxlint-plugin-decision.test.contexts.cases */
const CASES = [
  {
    name: "5 lines before and after by default",
    source: MANY_LINES,
    context: { scope: "lines" },
    sent: "// 2\n// 3\n// 4\n// 5\n// 6\nlog(\n);\n// 9\n// 10\n// 11\n// 12\n// 13",
  },
  {
    name: "no line on either side",
    source: MANY_LINES,
    context: { scope: "lines", before: 0, after: 0 },
    sent: "log(\n);",
  },
  {
    name: "the lines up to both ends of the file",
    source: "open;\nlog(1);\nclose;",
    context: { scope: "lines", before: 9, after: 9 },
    sent: "open;\nlog(1);\nclose;",
  },
  {
    name: "the lines that carriage returns end",
    source: "first;\ropen;\rlog(1);\rclose;\rlast;",
    context: { scope: "lines", before: 1, after: 1 },
    sent: "open;\nlog(1);\nclose;",
  },
  {
    name: "the nearest function",
    source: `export const make = ${ARROW};\n`,
    context: { scope: "enclosing", kind: "function" },
    sent: `make = ${ARROW}`,
  },
  {
    name: "a method, the nearest function",
    source: `export const make = () => ({ make() { log(1); } });\n`,
    context: { scope: "enclosing", kind: "function" },
    sent: "make() { log(1); }",
  },
  {
    name: "the nearest class",
    source: `const make = ${ARROW};\n`,
    context: { scope: "enclosing", kind: "class" },
    sent: CLASS,
  },
  {
    name: "the nearest class declaration",
    source: "class Shop { total = log(1); }\n",
    context: { scope: "enclosing", kind: "class" },
    sent: "class Shop { total = log(1); }",
  },
  {
    name: "the nearest class expression",
    source: "const Shop = class { total = log(1); };\n",
    context: { scope: "enclosing", kind: "class" },
    sent: "class { total = log(1); }",
  },
  {
    name: "the nearest class with the decorator before its export",
    source: "@Sale()\nexport class Shop { total = log(1); }\n",
    context: { scope: "enclosing", kind: "class" },
    sent: "@Sale()\nexport class Shop { total = log(1); }",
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
    name: "the statement outside every function",
    source: "// Opens.\nopen(log(1));\n",
    context: { scope: "enclosing", kind: "function" },
    sent: "open(log(1));",
  },
  {
    name: "the statement outside every class",
    source: "const one = 1, two = log(1);\n",
    context: { scope: "enclosing", kind: "class" },
    sent: "const one = 1, two = log(1);",
  },
  {
    name: "the statement outside every block",
    source: "export const one = log(1), two = 2;\n",
    context: { scope: "enclosing", kind: "block" },
    sent: "export const one = log(1), two = 2;",
  },
  {
    name: "the declaration of a function and another variable",
    source: "const one = () => 1, two = 2;\n",
    target: "function",
    context: { scope: "enclosing", kind: "class" },
    sent: "const one = () => 1, two = 2;",
  },
  {
    name: "the statement around a call at the bottom of a long sum",
    source: LONG_SUM,
    context: { scope: "enclosing", kind: "function" },
    sent: LONG_SUM,
  },
] as const;

const statesFor = Effect.fn(function* statesFor(source: string, rule: object) {
  const { env, requests } = yield* fakeProvider(answering(no));
  const setup = { rules: [{ ...LOG_RULE, ...rule }] };
  const run = yield* lintOnce({ files: { "a.ts": source }, setup, env });
  const received = yield* requests;
  const states = pipe(
    received,
    Arr.map(({ state }) => state),
  );
  return { states, printed: outputOf(run) };
});

const showsTheSource = Effect.fn(function* test({
  name: _name,
  source,
  sent,
  ...rule
}: (typeof CASES)[number]) {
  const { states, printed } = yield* statesFor(source, rule);
  deepStrictEqual(
    pipe(
      states,
      Arr.map(({ contexts }) => contexts),
    ),
    [{ c0: sent }],
    printed,
  );
});

/** @hime5 oxlint-plugin-decision.test.contexts.two-files */
const TWO_FILES = { "a.js": "log(1);\nlog(2);\nlog(\n); log(4);\n", "b.js": "log(5);\nlog(6);\n" };

const showsItsOwnLines = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(answering(no));
  const setup = { rules: [{ ...LOG_RULE, context: { scope: "lines", before: 1, after: 0 } }] };
  const run = yield* lintOnce({ files: TWO_FILES, setup, env });
  const received = yield* requests;
  const sent = pipe(
    received,
    Arr.map(({ state }) => state),
    Arr.sortWith(({ snippets }) => String(snippets["s0"]), Order.String),
  );
  deepStrictEqual(
    sent,
    [
      {
        snippets: { s0: "log(1)", s1: "log(2)", s2: "log(\n)", s3: "log(4)" },
        contexts: {
          c0: "log(1);",
          c1: "log(1);\nlog(2);",
          c2: "log(2);\nlog(\n); log(4);",
          c3: "log(\n); log(4);",
        },
      },
      {
        snippets: { s0: "log(5)", s1: "log(6)" },
        contexts: { c0: "log(5);", c1: "log(5);\nlog(6);" },
      },
    ],
    outputOf(run),
  );
});

/** @hime5 oxlint-plugin-decision.test.contexts.context-ref */
const CONTEXT_REF = /state\.contexts\.(?<ref>\w+)/u;

/** @hime5 oxlint-plugin-decision.test.contexts.in-turn */
const IN_TURN = `function shop() {
  log(1);
  const door = () => log(2);
  log(3);
}`;

const sharesAContext = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(answering(no));
  const setup = { rules: [{ ...LOG_RULE, context: { scope: "enclosing", kind: "function" } }] };
  const run = yield* lintOnce({ files: { "a.js": `${IN_TURN}\n` }, setup, env });
  const received = yield* requests;
  const shown = pipe(
    received,
    Arr.flatMap(({ state: { contexts = {} }, asked }) =>
      pipe(
        asked,
        Arr.map(({ snippet, instructions }) => {
          const { ref = "" } = Option.getOrThrow(groupsOf(CONTEXT_REF)(instructions));
          return [snippet, contexts[ref]] as const;
        }),
      ),
    ),
    Rec.fromEntries,
  );
  deepStrictEqual(
    shown,
    { "log(1)": IN_TURN, "log(2)": "door = () => log(2)", "log(3)": IN_TURN },
    outputOf(run),
  );
});

/** @hime5 oxlint-plugin-decision.test.contexts.nothing-around */
const NOTHING_AROUND = [
  { name: "a call of its own", target: "call", kind: "function", source: "log(1);" },
  { name: "an optional call of its own", target: "call", kind: "class", source: "log?.(1);" },
  {
    name: "a function declaration",
    target: "function",
    kind: "class",
    source: "function one() {}",
  },
  {
    name: "an exported function declaration",
    target: "function",
    kind: "function",
    source: "export default function one() {}",
  },
  {
    name: "a function in an exported variable",
    target: "function",
    kind: "block",
    source: "export const one = () => 1;",
  },
  { name: "a statement", target: "statement", kind: "class", source: "const one = log(1);" },
  {
    name: "a call that is exported whole",
    target: "call",
    kind: "block",
    source: "export = log(1);",
  },
] as const;

const hasNoContext = Effect.fn(function* test({
  target,
  kind,
  source,
}: (typeof NOTHING_AROUND)[number]) {
  const { states, printed } = yield* statesFor(`${source}\n`, {
    target,
    context: { scope: "enclosing", kind },
  });
  deepStrictEqual(
    pipe(
      states,
      Arr.map((state) => "contexts" in state),
    ),
    [false],
    printed,
  );
});

const countsFromTheDecorator = Effect.fn(function* test() {
  const source = "// Sells.\n@Sale()\n@Open()\nexport class Shop {}\n";
  const context = { scope: "lines", before: 0, after: 0 };
  const { states, printed } = yield* statesFor(source, { target: "statement", context });
  deepStrictEqual(
    states,
    [
      {
        snippets: { s0: "@Sale()\n@Open()\nexport class Shop {}" },
        contexts: { c0: "@Sale()\n@Open()\nexport class Shop {}" },
      },
    ],
    printed,
  );
});

const countsFromTheMethod = Effect.fn(function* test() {
  const source = "class Shop {\n  one = 1;\n  @Get()\n  @Auth()\n  find() {}\n}\n";
  const context = { scope: "lines", before: 1, after: 0 };
  const { states, printed } = yield* statesFor(source, { target: "function", context });
  deepStrictEqual(
    states,
    [
      {
        snippets: { s0: "@Get()\n  @Auth()\n  find() {}" },
        contexts: { c0: "  one = 1;\n  @Get()\n  @Auth()\n  find() {}" },
      },
    ],
    printed,
  );
});

/** @hime5 oxlint-plugin-decision.test.contexts.run */
const RUN = "function run() {}";

/** @hime5 oxlint-plugin-decision.test.contexts.commented */
interface Commented {
  readonly name: string;
  readonly source: string;
  readonly target?: string;
  readonly sent: readonly string[];
}

/** @hime5 oxlint-plugin-decision.test.contexts.many */
const MANY = 5000;

/** @hime5 oxlint-plugin-decision.test.contexts.many-comments */
const MANY_COMMENTS = Str.repeat(MANY)("//\n");

/** @hime5 oxlint-plugin-decision.test.contexts.above */
const ABOVE: readonly Commented[] = [
  {
    name: "a comment above the decorator before an export",
    source: "/** A shop. */\n@Sale()\nexport class Shop {}",
    target: "statement",
    sent: ["/** A shop. */\n@Sale()\nexport class Shop {}"],
  },
  {
    name: "a comment above the decorator before a default export",
    source: "/** A shop. */ @Sale() export default class Shop {}",
    target: "statement",
    sent: ["/** A shop. */ @Sale() export default class Shop {}"],
  },
  {
    name: "a comment on the same line as other code",
    source: `open(/* Runs. */ ${RUN});`,
    sent: [`/* Runs. */ ${RUN}`],
  },
  {
    name: "a comment that ends on the same line as the match",
    source: `open(/* Runs\nfast. */ ${RUN});`,
    sent: [`/* Runs\nfast. */ ${RUN}`],
  },
  {
    name: "two comments on one line",
    source: `open;\n/* Runs. */ // Fast.\n${RUN}`,
    sent: [`/* Runs. */ // Fast.\n${RUN}`],
  },
  {
    name: "no comment that ends the line of other code",
    source: `open; /* Opens. */ // Now.\n// Runs.\n${RUN}`,
    sent: [`// Runs.\n${RUN}`],
  },
  {
    name: "nothing when only other code has a comment",
    source: `open; // Opens.\n${RUN}`,
    sent: [],
  },
  {
    name: "nothing when only the class around a method has a comment",
    source: "class Shop { // Holds things.\n  run() {}\n}",
    sent: [],
  },
  { name: "a comment on the same line", source: `/* Runs. */${RUN}`, sent: [`/* Runs. */${RUN}`] },
  {
    name: "a comment above a default export",
    source: `// Runs.\nexport default ${RUN}`,
    sent: [`// Runs.\nexport default ${RUN}`],
  },
  {
    name: "a comment above an export assignment",
    source: "// Runs.\nexport = () => 1;",
    sent: ["// Runs.\nexport = () => 1"],
  },
  {
    name: "a comment above an export assignment of a call",
    source: "// Makes.\nexport = make(1);",
    target: "call",
    sent: ["// Makes.\nexport = make(1)"],
  },
  {
    name: "a comment between the decorator and a method",
    source: "class Shop {\n  @Get()\n  /** Finds. */\n  find() {}\n}",
    sent: ["@Get()\n  /** Finds. */\n  find() {}"],
  },
  {
    name: "a comment between two decorators",
    source: "class Shop {\n  @Get()\n  /** Finds. */\n  @Auth()\n  find() {}\n}",
    sent: ["@Get()\n  /** Finds. */\n  @Auth()\n  find() {}"],
  },
  {
    name: "a comment above the decorator before the one below it",
    source: "/** A shop. */\n@Sale()\n/* Open. */\nexport class Shop {}",
    target: "statement",
    sent: ["/** A shop. */\n@Sale()\n/* Open. */\nexport class Shop {}"],
  },
  {
    name: "a comment between the decorator and an export",
    source: "@Sale()\n/** A shop. */\nexport class Shop {}",
    target: "statement",
    sent: ["@Sale()\n/** A shop. */\nexport class Shop {}"],
  },
  {
    name: "a comment between the decorator and the field of a call",
    source:
      "class Shop {\n  @Input()\n  /** Label. */\n  label = make();\n  @Input()\n  /** Size. */\n  accessor size = count();\n}",
    target: "call",
    sent: ["/** Label. */\n  label = make()", "/** Size. */\n  accessor size = count()"],
  },
  {
    name: "no comment that ends the line of a decorator",
    source: "class Shop {\n  @Get() // By id.\n  find() {}\n}",
    sent: [],
  },
  {
    name: "a comment after other code",
    source: `// Opens.\nopen;\n// Runs.\n${RUN}`,
    sent: [`// Runs.\n${RUN}`],
  },
  {
    name: "thousands of comments",
    source: `${MANY_COMMENTS}${RUN}`,
    sent: [`${MANY_COMMENTS}${RUN}`],
  },
  {
    name: "neither a license nor a heading above a gap",
    source: `// Copyright.\n// All rights.\n\n// Helpers.\n\n// Runs.\n// Fast.\n${RUN}`,
    sent: [`// Runs.\n// Fast.\n${RUN}`],
  },
  { name: "nothing when a gap follows the comment", source: `// Helpers.\n\n${RUN}`, sent: [] },
  {
    name: "a comment above an awaited, an assigned and a returned call",
    source:
      "// Waits.\nawait one();\n// Keeps.\nconst two = await two()!;\n// Sets.\nthree.four = five();\nfunction six() {\n  // Ends.\n  return seven();\n}",
    target: "call",
    sent: [
      "// Waits.\nawait one()",
      "// Keeps.\nconst two = await two()",
      "// Sets.\nthree.four = five()",
      "// Ends.\n  return seven()",
    ],
  },
  {
    name: "a comment above a yielded, a discarded and a thrown call",
    source:
      "function* all() {\n  // Gives.\n  yield one();\n  // Drops.\n  void two();\n  // Fails.\n  throw three();\n}",
    target: "call",
    sent: ["// Gives.\n  yield one()", "// Drops.\n  void two()", "// Fails.\n  throw three()"],
  },
  {
    name: "a comment above an optional call in a declaration, an assignment and a return",
    source:
      "// Keeps.\nconst one = open?.();\n// Sets.\ntwo.three = shop?.open() as Door;\nfunction four() {\n  // Ends.\n  return shop.door?.close();\n}",
    target: "call",
    sent: [
      "// Keeps.\nconst one = open?.()",
      "// Sets.\ntwo.three = shop?.open()",
      "// Ends.\n  return shop.door?.close()",
    ],
  },
  {
    name: "a comment above a class field that starts with a call",
    source:
      "// Sells.\nclass Shop {\n  // Opens.\n  private readonly door = open(Door);\n  // Counts.\n  accessor total = count();\n  // Closes.\n  shut = [close()];\n}",
    target: "call",
    sent: [
      "// Opens.\n  private readonly door = open(Door)",
      "// Counts.\n  accessor total = count()",
    ],
  },
  {
    name: "a comment above a semicolon that guards the start of a line",
    source:
      "// Runs.\n;(() => {})()\nopen()\n// Goes.\n;[1, 2].forEach(go)\nclose(); // Ends.\n;[3].map(go)",
    target: "statement",
    sent: ["// Runs.\n;(() => {})()", "// Goes.\n;[1, 2].forEach(go)"],
  },
  {
    name: "no comment before the semicolon that ends other code",
    source: "open() /* Ends. */;[1, 2].forEach(go)",
    target: "statement",
    sent: [],
  },
  {
    name: "a comment between the start of a statement and its call",
    source:
      "const one =\n  // Opens.\n  open();\nfunction two() {\n  return (\n    // Closes.\n    close()\n  );\n}\nif (three) throw /* Fails. */ fail();",
    target: "call",
    sent: ["// Opens.\n  open()", "// Closes.\n    close()", "/* Fails. */ fail()"],
  },
  {
    name: "a comment between a name and its function",
    source: "const add = /** Adds. */ (one) => one;",
    sent: ["add = /** Adds. */ (one) => one"],
  },
  {
    name: "the comment above the statement before the one inside it",
    source: "// Outer.\nconst one =\n  // Inner.\n  open();",
    target: "call",
    sent: ["// Outer.\nconst one =\n  // Inner.\n  open()"],
  },
  {
    name: "a comment above the second variable of a declaration alone",
    source: "// Both.\nconst one = () => 1,\n  // Second.\n  two = () => 2;",
    sent: ["// Both.\nconst one = () => 1", "// Second.\n  two = () => 2"],
  },
  {
    name: "no comment above the call around the match",
    source: "// Outer.\nouter(inner());",
    target: "call",
    sent: ["// Outer.\nouter(inner())"],
  },
  { name: "no comment before other code", source: `// Opens.\nopen;\n${RUN}`, sent: [] },
  { name: "no first line that names the program", source: `#!/usr/bin/env node\n${RUN}`, sent: [] },
];

const takesTheComment = Effect.fn(function* test({ source, target = "function", sent }: Commented) {
  const rule = { target, context: { scope: "comment" } };
  const { states, printed } = yield* statesFor(`${source}\n`, rule);
  const snippets: readonly string[] = pipe(
    states,
    Arr.flatMap((state) => Rec.values(state.snippets)),
  );
  deepStrictEqual(snippets, sent, printed);
});

layer(nodeServices, { excludeTestServices: true })("the context of a match", (it) => {
  it.effect.each(CASES)("is $name", showsTheSource);

  it.effect("holds the lines around each match of each file", showsItsOwnLines);

  it.effect("is its own function next to matches that share another one", sharesAContext);

  it.effect.each(NOTHING_AROUND)("is left out for $name with nothing around it", hasNoContext);

  it.effect("starts at the first decorator before an export", countsFromTheDecorator);

  it.effect("starts at the first decorator of a method", countsFromTheMethod);

  it.effect.each(ABOVE)("of scope comment takes $name", takesTheComment);
});
