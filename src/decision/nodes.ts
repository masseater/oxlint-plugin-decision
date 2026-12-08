import type { Location } from "@oxlint/plugins";
import { Option, String as Str, Record as Rec } from "effect";

import type { AstNode, Target } from "./types.ts";

/**
 * Line number where a whole-file report is placed, since oxlint counts lines from one.
 * @hime5 oxlint-plugin-decision.nodes.first-line
 */
const FIRST_LINE = 1;

/**
 * Column where a whole-file report starts, since oxlint counts columns from zero.
 * @hime5 oxlint-plugin-decision.nodes.first-column
 */
const FIRST_COLUMN = 0;

/**
 * AST node types each rule target listens to, so a function, call, JSX or file rule visits the
 * right nodes.
 * @hime5 oxlint-plugin-decision.nodes.target-node-types
 */
export const TARGET_NODE_TYPES = {
  function: ["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"],
  call: ["CallExpression"],
  jsx: ["JSXElement"],
  file: ["Program"],
} as const satisfies Readonly<Record<Target, readonly string[]>>;

/**
 * Parent node types that give an anonymous function its name, mapped to the field that holds the
 * function.
 * @hime5 oxlint-plugin-decision.nodes.named-parents
 */
const NAMED_PARENTS = {
  VariableDeclarator: "init",
  Property: "value",
  MethodDefinition: "value",
  PropertyDefinition: "value",
} as const;

/**
 * Field of a naming parent that holds the function value, either a declarator's initializer or a
 * property's value.
 */
type NamedField = (typeof NAMED_PARENTS)[keyof typeof NAMED_PARENTS];

/**
 * Lookup set of the naming parent types, used to narrow a node type before indexing the field map.
 * @hime5 oxlint-plugin-decision.nodes.named-parent-types
 */
const NAMED_PARENT_TYPES: ReadonlySet<string> = new Set(Rec.keys(NAMED_PARENTS));

/**
 * Type guard telling whether a parent node type is one that can give an anonymous function its
 * name.
 */
const isNamedParentType = (type: string): type is keyof typeof NAMED_PARENTS =>
  NAMED_PARENT_TYPES.has(type);

/**
 * Function node types that have no name of their own and take the name of the binding or property
 * they are assigned to.
 * @hime5 oxlint-plugin-decision.nodes.anonymous-functions
 */
const ANONYMOUS_FUNCTIONS: ReadonlySet<string> = new Set([
  "FunctionExpression",
  "ArrowFunctionExpression",
]);

/**
 * Tells whether a parent binds an anonymous function under a name, so the snippet should start at
 * the declaration instead of the bare function.
 */
const holdsAsName = (parent: AstNode, node: AstNode): boolean => {
  if (!isNamedParentType(parent.type)) {
    return false;
  }
  const field: NamedField = NAMED_PARENTS[parent.type];
  return ANONYMOUS_FUNCTIONS.has(node.type) && parent[field] === node;
};

/**
 * Node whose text is sent as the snippet: the naming declarator or property for an assigned
 * anonymous function, otherwise the node itself.
 */
export const snippetNodeFor = (node: AstNode): AstNode =>
  Option.fromNullishOr(node.parent).pipe(
    Option.filter((parent) => holdsAsName(parent, node)),
    Option.getOrElse((): AstNode => node),
  );

/**
 * Report location covering only the opening line of a text, so long functions and files are
 * underlined at their first line.
 */
const headOf = (text: string, line: number, column: number): Location => {
  const [first] = Str.split(text, "\n");
  return { start: { line, column }, end: { line, column: column + first.length } };
};

/**
 * Where a finding is underlined for each rule target: the head of a function, the whole call, the
 * opening JSX tag, or the first line of a file.
 * @hime5 oxlint-plugin-decision.nodes.report-loc
 */
export const REPORT_LOC = {
  function: (node: AstNode, text: string): Location =>
    headOf(text, node.loc.start.line, node.loc.start.column),
  call: (node: AstNode): Location => node.loc,
  jsx: (node: AstNode): Location =>
    Option.getOrElse(Option.fromNullishOr(node.openingElement), () => node).loc,
  file: (_node: AstNode, text: string): Location => headOf(text, FIRST_LINE, FIRST_COLUMN),
} as const satisfies Readonly<Record<Target, (node: AstNode, text: string) => Location>>;
