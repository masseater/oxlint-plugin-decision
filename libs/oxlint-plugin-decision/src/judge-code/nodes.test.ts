import type { Context, Location, VisitorWithHooks } from "@oxlint/plugins";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, Record as Rec, String as Str, Struct, pipe } from "effect";
import { constantFrom, nat, record } from "fast-check";
import { RuleTester } from "oxlint/plugins-dev";

import type { ResolvedRule, SyntaxNode } from "./match.ts";
import { reportLocOf, snippetNodeFor, targetingOf, textOf } from "./nodes.ts";

type Target = ResolvedRule["target"];

/** @hime5 oxlint-plugin-decision.test.nodes.runs */
const RUNS = 200;

/** @hime5 oxlint-plugin-decision.test.nodes.first-line */
const FIRST_LINE = 1;

/** @hime5 oxlint-plugin-decision.test.nodes.start */
const START = 0;

/** @hime5 oxlint-plugin-decision.test.nodes.replayed-seed */
const REPLAYED_SEED = 1;

/** @hime5 oxlint-plugin-decision.test.nodes.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAYED_SEED];

/** @hime5 oxlint-plugin-decision.test.nodes.most-lines */
const MOST_LINES = 6;

/** @hime5 oxlint-plugin-decision.test.nodes.most-columns */
const MOST_COLUMNS = 40;

/** @hime5 oxlint-plugin-decision.test.nodes.line-terminators */
const LINE_TERMINATORS = {
  "line feed": "\n",
  "carriage return": "\r",
  "carriage return and line feed": "\r\n",
  "line separator": "\u2028",
  "paragraph separator": "\u2029",
} as const;

type Terminator = keyof typeof LINE_TERMINATORS;

const TERMINATORS = Struct.keys(LINE_TERMINATORS);

/** @hime5 oxlint-plugin-decision.test.nodes.blocks */
const BLOCKS = {
  function: ["function held() {", "}"],
  call: ["run(", "1,", ")"],
  jsx: ["<p>", "text", "</p>;"],
  statement: ["const held = [", "1,", "];"],
  file: ["run();", "// end"],
} as const satisfies Readonly<Record<Target, readonly string[]>>;

/** @hime5 oxlint-plugin-decision.test.nodes.targets */
const TARGETS = Struct.keys(BLOCKS);

/** @hime5 oxlint-plugin-decision.test.nodes.placed */
interface Placed {
  readonly target: Target;
  readonly before: number;
  readonly column: number;
  readonly terminator: Terminator;
}

/** @hime5 oxlint-plugin-decision.test.nodes.held */
interface Held {
  readonly open: string;
  readonly name: string;
  readonly value: string;
  readonly close: string;
}

/** @hime5 oxlint-plugin-decision.test.nodes.naming-holders */
const NAMING_HOLDERS: readonly Omit<Held, "value">[] = [
  { open: "const ", name: "held = ", close: ";" },
  { open: "run({ ", name: "held: ", close: " });" },
  { open: "class One { ", name: "held = ", close: " }" },
  { open: "(", name: "one.held = ", close: ");" },
];

/** @hime5 oxlint-plugin-decision.test.nodes.other-holders */
const OTHER_HOLDERS: readonly Omit<Held, "value">[] = [
  { open: "run(", name: "", close: ");" },
  { open: "run({ [", name: "", close: "]: 1 });" },
  { open: "(", name: "", close: ")();" },
];

/** @hime5 oxlint-plugin-decision.test.nodes.function-values */
const FUNCTION_VALUES: readonly string[] = ["function () {}", "function own() {}", "() => 1"];

/** @hime5 oxlint-plugin-decision.test.nodes.other-values */
const OTHER_VALUES: readonly string[] = ["other()", "one.other()"];

/** @hime5 oxlint-plugin-decision.test.nodes.methods */
const METHODS: readonly Held[] = [
  { open: "class One { ", name: "held", value: "() {}", close: " }" },
  { open: "run({ ", name: "held", value: "() {}", close: " });" },
];

const heldBy = (
  holders: readonly Omit<Held, "value">[],
  values: readonly string[],
): readonly Held[] =>
  pipe(
    holders,
    Arr.flatMap((holder) =>
      pipe(
        values,
        Arr.map((value) => ({ ...holder, value })),
      ),
    ),
  );

/** @hime5 oxlint-plugin-decision.test.nodes.named-functions */
const NAMED_FUNCTIONS: readonly Held[] = [...heldBy(NAMING_HOLDERS, FUNCTION_VALUES), ...METHODS];

/** @hime5 oxlint-plugin-decision.test.nodes.unnamed */
const UNNAMED: readonly Held[] = [
  ...heldBy(OTHER_HOLDERS, FUNCTION_VALUES),
  ...heldBy(NAMING_HOLDERS, OTHER_VALUES),
];

const runNow = (_name: string, run: () => unknown): void => {
  run();
};

const readNodes = <Value>(
  code: string,
  types: readonly string[],
  read: (context: Context, node: SyntaxNode) => Value,
): readonly Value[] => {
  const values: Value[] = [];
  RuleTester.describe = runNow;
  RuleTester.it = runNow;
  const create = (context: Context): VisitorWithHooks => {
    const visit = (node: SyntaxNode): void => {
      values.push(read(context, node));
    };
    return pipe(
      types,
      Arr.map((type): readonly [string, typeof visit] => [type, visit]),
      Rec.fromEntries,
    );
  };
  new RuleTester().run(
    "reader",
    { create },
    { valid: [{ code, filename: "one.jsx" }], invalid: [] },
  );
  return values;
};

const spanOf = (line: number, column: number, width: number): Location => ({
  start: { line, column },
  end: { line, column: column + width },
});

const codeOf = ({ target, before, column, terminator }: Placed): string => {
  const ending = LINE_TERMINATORS[terminator];
  const block = pipe(BLOCKS[target], Arr.join(ending));
  return `${Str.repeat(before)(`// before${ending}`)}${Str.repeat(column)(" ")}${block}`;
};

const underlinedOf = (plan: Placed): Location => {
  const { target, before, column } = plan;
  const line = before + FIRST_LINE;
  const [first] = BLOCKS[target];
  switch (target) {
    case "function":
    case "statement":
    case "jsx": {
      return spanOf(line, column, first.length);
    }
    case "file": {
      const [top] = Str.split(codeOf(plan), LINE_TERMINATORS[plan.terminator]);
      return spanOf(FIRST_LINE, START, top.length);
    }
    case "call": {
      return {
        start: { line, column },
        end: { line: line + BLOCKS.call.length - FIRST_LINE, column: FIRST_LINE },
      };
    }
    default: {
      return target;
    }
  }
};

const sentWith = ({ open, name, value, close }: Held): string => {
  const types = [...targetingOf("function").visited, ...targetingOf("call").visited];
  const sent = readNodes(`${open}${name}${value}${close}`, types, (context, node) => ({
    alone: textOf(context, node),
    snippet: textOf(context, snippetNodeFor(node)),
  }));
  return pipe(
    sent,
    Arr.filter(({ alone }) => alone === value),
    Arr.map(({ snippet }) => snippet),
    Arr.join(" and "),
  );
};

const belowState = (target: Target): string => `a ${target} below other lines`;

const endState = (terminator: Terminator): string => `lines that end with a ${terminator}`;

const valueAt = (observations: readonly Observation[], checkpoint: string): unknown =>
  pipe(
    observations,
    Arr.findFirst((observation) => observation.checkpoint === checkpoint),
    Option.map(({ value }) => value),
    Option.getOrUndefined,
  );

oracleProperty<Placed, Location>({
  id: "oxlint-plugin-decision.nodes.report-location",
  owns: ["src/judge-code/nodes.ts#reportLocOf"],
  law: {
    statement:
      "A finding underlines the first line of a function or a statement, line 1 of a file, the opening tag of a JSX element and the whole of a call.",
    authority: "libs/oxlint-plugin-decision/skills/write-decision-rules/SKILL.md",
    limits: "Lines that end with one of the line terminators of JavaScript.",
  },
  histories: {
    arbitrary: record({
      target: constantFrom(...TARGETS),
      before: nat({ max: MOST_LINES }),
      column: nat({ max: MOST_COLUMNS }),
      terminator: constantFrom(...TERMINATORS),
    }),
    states: [...pipe(TARGETS, Arr.map(belowState)), ...pipe(TERMINATORS, Arr.map(endState))],
    constructed: [
      ...pipe(
        TARGETS,
        Arr.map((target) => ({
          name: belowState(target),
          enters: [belowState(target)],
          build: (placed: Placed): Placed => ({ ...placed, target, before: MOST_LINES }),
        })),
      ),
      ...pipe(
        TERMINATORS,
        Arr.map((terminator) => ({
          name: endState(terminator),
          enters: [endState(terminator)],
          build: (placed: Placed): Placed => ({ ...placed, terminator }),
        })),
      ),
    ],
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  reached: ({ target, before, terminator }) => [
    ...pipe(
      Option.liftPredicate(belowState(target), () => before > START),
      Option.toArray,
    ),
    endState(terminator),
  ],
  model: underlinedOf,
  driver: (plan, observe) => {
    const { visited, asked } = targetingOf(plan.target);
    const [locs] = readNodes(codeOf(plan), visited, (context, node) =>
      pipe(
        asked(node),
        Arr.map((one) => reportLocOf(context, one, plan.target)),
      ),
    );
    observe("loc", pipe(locs ?? [], Arr.head, Option.getOrUndefined));
  },
  check: (_plan, observations, loc) =>
    differs("loc", "underlined text", valueAt(observations, "loc"), loc) ?? pass,
});

oracleProperty<Held, string>({
  id: "oxlint-plugin-decision.nodes.named-snippet",
  owns: ["src/judge-code/nodes.ts#snippetNodeFor"],
  law: {
    statement:
      "A function without a name of its own is sent together with the variable, property, method or assignment that holds it as its value, and any other node is sent alone.",
    authority: "libs/oxlint-plugin-decision/skills/write-decision-rules/SKILL.md",
    limits: "The holders and the nodes listed in this file.",
  },
  histories: [...NAMED_FUNCTIONS, ...UNNAMED],
  model: (held) => {
    if (NAMED_FUNCTIONS.includes(held)) {
      return `${held.name}${held.value}`;
    }
    return held.value;
  },
  driver: (held, observe) => {
    observe("sent", sentWith(held));
  },
  check: (_held, observations, expected) =>
    differs("sent", "sent source", valueAt(observations, "sent"), expected) ?? pass,
});
