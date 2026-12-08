import type { Location } from "@oxlint/plugins";
import { Option, String as Str, Record as Rec } from "effect";

import type { AstNode, Target } from "./types.ts";

/** @hime5 oxlint-plugin-decision.nodes.first-line Line number where a whole-file report is placed, since oxlint counts lines from one. */
const FIRST_LINE = 1;

/** @hime5 oxlint-plugin-decision.nodes.first-column Column where a whole-file report starts, since oxlint counts columns from zero. */
const FIRST_COLUMN = 0;

/** @hime5 oxlint-plugin-decision.nodes.target-node-types AST node types each rule target listens to, so a function, call, JSX or file rule visits the right nodes. */
export const TARGET_NODE_TYPES = {
  function: ["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"],
  call: ["CallExpression"],
  jsx: ["JSXElement"],
  file: ["Program"],
} as const satisfies Readonly<Record<Target, readonly string[]>>;

/** @hime5 oxlint-plugin-decision.nodes.named-parents Parent node types that give an anonymous function its name, mapped to the field that holds the function. */
const NAMED_PARENTS = {
  VariableDeclarator: "init",
  Property: "value",
  MethodDefinition: "value",
  PropertyDefinition: "value",
} as const;

type NamedField = (typeof NAMED_PARENTS)[keyof typeof NAMED_PARENTS];

/** @hime5 oxlint-plugin-decision.nodes.named-parent-types Lookup set of the naming parent types, used to narrow a node type before indexing the field map. */
const NAMED_PARENT_TYPES: ReadonlySet<string> = new Set(Rec.keys(NAMED_PARENTS));

const isNamedParentType = (type: string): type is keyof typeof NAMED_PARENTS =>
  NAMED_PARENT_TYPES.has(type);

/** @hime5 oxlint-plugin-decision.nodes.anonymous-functions Function node types that have no name of their own and take the name of the binding or property they are assigned to. */
const ANONYMOUS_FUNCTIONS: ReadonlySet<string> = new Set([
  "FunctionExpression",
  "ArrowFunctionExpression",
]);

const holdsAsName = (parent: AstNode, node: AstNode): boolean => {
  if (!isNamedParentType(parent.type)) {
    return false;
  }
  const field: NamedField = NAMED_PARENTS[parent.type];
  return ANONYMOUS_FUNCTIONS.has(node.type) && parent[field] === node;
};

export const snippetNodeFor = (node: AstNode): AstNode =>
  Option.fromNullishOr(node.parent).pipe(
    Option.filter((parent) => holdsAsName(parent, node)),
    Option.getOrElse((): AstNode => node),
  );

const headOf = (text: string, line: number, column: number): Location => {
  const [first] = Str.split(text, "\n");
  return { start: { line, column }, end: { line, column: column + first.length } };
};

/** @hime5 oxlint-plugin-decision.nodes.report-loc Where a finding is underlined for each rule target: the head of a function, the whole call, the opening JSX tag, or the first line of a file. */
export const REPORT_LOC = {
  function: (node: AstNode, text: string): Location =>
    headOf(text, node.loc.start.line, node.loc.start.column),
  call: (node: AstNode): Location => node.loc,
  jsx: (node: AstNode): Location =>
    Option.getOrElse(Option.fromNullishOr(node.openingElement), () => node).loc,
  file: (_node: AstNode, text: string): Location => headOf(text, FIRST_LINE, FIRST_COLUMN),
} as const satisfies Readonly<Record<Target, (node: AstNode, text: string) => Location>>;
