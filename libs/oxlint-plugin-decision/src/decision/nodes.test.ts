import type { Location } from "@oxlint/plugins";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { array, constantFrom, nat, record, string } from "fast-check";

import { REPORT_LOC, snippetNodeFor } from "./nodes.ts";
import type { AstNode, Target } from "./types.ts";

/** @hime5 oxlint-plugin-decision.test.nodes.runs */
const RUNS = 200;

/** @hime5 oxlint-plugin-decision.test.nodes.one */
const ONE = 1;

/** @hime5 oxlint-plugin-decision.test.nodes.start */
const START = 0;

/** @hime5 oxlint-plugin-decision.test.nodes.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 oxlint-plugin-decision.test.nodes.most-lines */
const MOST_LINES = 6;

/** @hime5 oxlint-plugin-decision.test.nodes.most-columns */
const MOST_COLUMNS = 40;

/** @hime5 oxlint-plugin-decision.test.nodes.targets */
const TARGETS: readonly Target[] = ["function", "file", "jsx", "call"];

/** @hime5 oxlint-plugin-decision.test.nodes.line-terminators */
const LINE_TERMINATORS: readonly string[] = ["\n", "\r", "\r\n", "\u2028", "\u2029"];

/** @hime5 oxlint-plugin-decision.test.nodes.placed */
interface Placed {
  readonly target: Target;
  readonly lines: readonly string[];
  readonly terminator: string;
  readonly line: number;
  readonly column: number;
}

/** @hime5 oxlint-plugin-decision.test.nodes.naming-holders */
const NAMING_HOLDERS: readonly string[] = [
  "VariableDeclarator.init",
  "Property.value",
  "MethodDefinition.value",
  "PropertyDefinition.value",
];

/** @hime5 oxlint-plugin-decision.test.nodes.other-holders */
const OTHER_HOLDERS: readonly string[] = ["CallExpression.callee", "Property.key"];

/** @hime5 oxlint-plugin-decision.test.nodes.anonymous-functions */
const ANONYMOUS_FUNCTIONS: readonly string[] = ["FunctionExpression", "ArrowFunctionExpression"];

/** @hime5 oxlint-plugin-decision.test.nodes.other-nodes */
const OTHER_NODES: readonly string[] = ["FunctionDeclaration", "CallExpression"];

/** @hime5 oxlint-plugin-decision.test.nodes.held */
interface Held {
  readonly type: string;
  readonly holder: string;
}

/** @hime5 oxlint-plugin-decision.test.nodes.writable-node */
type WritableNode = { -readonly [Key in keyof AstNode]: AstNode[Key] };

const spanOf = (line: number, column: number, width: number): Location => ({
  start: { line, column },
  end: { line, column: column + width },
});

const wholeOf = ({ lines, line, column }: Placed): Location => ({
  start: { line, column },
  end: { line: line + lines.length, column: ONE },
});

const openingOf = ({ line, column }: Placed): Location => spanOf(line, column, ONE);

const placedNode = (plan: Placed): AstNode => ({
  type: plan.target,
  range: [START, START],
  loc: wholeOf(plan),
  openingElement: { loc: openingOf(plan) },
});

const nodeOf = (type: string): WritableNode => ({
  type,
  range: [START, START],
  loc: spanOf(ONE, START, START),
});

const heldNode = ({ type, holder }: Held): readonly [child: AstNode, parent: AstNode] => {
  const [parentType, field = ""] = Str.split(".")(holder);
  const parent = nodeOf(parentType);
  const child: AstNode = { ...nodeOf(type), parent };
  Object.assign(parent, { [field]: child });
  return [child, parent];
};

const underlinedOf = (plan: Placed): Location => {
  const { target, lines, line, column } = plan;
  const [first = ""] = lines;
  switch (target) {
    case "function": {
      return spanOf(line, column, first.length);
    }
    case "file": {
      return spanOf(ONE, START, first.length);
    }
    case "jsx": {
      return openingOf(plan);
    }
    case "call": {
      return wholeOf(plan);
    }
    default: {
      return target;
    }
  }
};

const valueAt = (observations: readonly Observation[], checkpoint: string): unknown =>
  pipe(
    observations,
    Arr.findFirst((observation) => observation.checkpoint === checkpoint),
    Option.map(({ value }) => value),
    Option.getOrUndefined,
  );

/** @hime5 oxlint-plugin-decision.test.nodes.line-arbitrary */
const lineArbitrary = string().map(Str.replaceAll(/[\n\r\u2028\u2029]/gu, ""));

/** @hime5 oxlint-plugin-decision.test.nodes.line-number-arbitrary */
const lineNumberArbitrary = nat({ max: MOST_LINES }).map((line) => line + ONE);

oracleProperty<Placed, Location>({
  id: "oxlint-plugin-decision.nodes.report-location",
  owns: ["src/decision/nodes.ts#REPORT_LOC"],
  law: {
    statement:
      "A finding underlines the first line of a function, line 1 of a file, the opening tag of a JSX element and the whole of a call.",
    authority: "libs/oxlint-plugin-decision/skills/write-decision-rules/SKILL.md",
    limits: "Lines that end with one of the line terminators of JavaScript.",
  },
  histories: {
    arbitrary: record({
      target: constantFrom(...TARGETS),
      lines: array(lineArbitrary, { minLength: ONE, maxLength: MOST_LINES }),
      terminator: constantFrom(...LINE_TERMINATORS),
      line: lineNumberArbitrary,
      column: nat({ max: MOST_COLUMNS }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: underlinedOf,
  driver: (plan, observe) => {
    const text = pipe(plan.lines, Arr.join(plan.terminator));
    observe("loc", REPORT_LOC[plan.target](placedNode(plan), text));
  },
  check: (_plan, observations, loc) =>
    differs("loc", "underlined text", valueAt(observations, "loc"), loc) ?? pass,
});

oracleProperty<Held, boolean>({
  id: "oxlint-plugin-decision.nodes.named-snippet",
  owns: ["src/decision/nodes.ts#snippetNodeFor"],
  law: {
    statement:
      "A function without a name of its own is sent together with the variable, property or method that holds it as its value, and any other node is sent alone.",
    authority: "libs/oxlint-plugin-decision/skills/write-decision-rules/SKILL.md",
    limits: "The holders and the nodes listed in this file.",
  },
  histories: {
    arbitrary: record({
      type: constantFrom(...ANONYMOUS_FUNCTIONS, ...OTHER_NODES),
      holder: constantFrom(...NAMING_HOLDERS, ...OTHER_HOLDERS),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: ({ type, holder }) =>
    ANONYMOUS_FUNCTIONS.includes(type) && NAMING_HOLDERS.includes(holder),
  driver: (plan, observe) => {
    const [child, parent] = heldNode(plan);
    const sent = snippetNodeFor(child);
    observe("with holder", sent === parent);
    observe("alone", sent === child);
  },
  check: (_plan, observations, isNamed) =>
    differs("with holder", "sent node", valueAt(observations, "with holder"), isNamed) ??
    differs("alone", "sent node", valueAt(observations, "alone"), !isNamed) ??
    pass,
});
