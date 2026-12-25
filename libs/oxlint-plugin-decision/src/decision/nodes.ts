import type { Location } from "@oxlint/plugins";
import { Option, String as Str, Record as Rec, pipe } from "effect";

import type { AstNode, Target } from "./types.ts";

/** @hime5 oxlint-plugin-decision.nodes.first-line */
const FIRST_LINE = 1;

/** @hime5 oxlint-plugin-decision.nodes.first-column */
const FIRST_COLUMN = 0;

/** @hime5 oxlint-plugin-decision.nodes.target-node-types */
export const TARGET_NODE_TYPES = {
  function: ["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"],
  call: ["CallExpression"],
  jsx: ["JSXElement"],
  file: ["Program"],
} as const satisfies Readonly<Record<Target, readonly string[]>>;

/** @hime5 oxlint-plugin-decision.nodes.named-parents */
const NAMED_PARENTS = {
  VariableDeclarator: "init",
  Property: "value",
  MethodDefinition: "value",
  PropertyDefinition: "value",
} as const;

type NamedField = (typeof NAMED_PARENTS)[keyof typeof NAMED_PARENTS];

/** @hime5 oxlint-plugin-decision.nodes.named-parent-types */
const NAMED_PARENT_TYPES: ReadonlySet<string> = new Set(Rec.keys(NAMED_PARENTS));

const isNamedParentType = (type: string): type is keyof typeof NAMED_PARENTS =>
  NAMED_PARENT_TYPES.has(type);

/** @hime5 oxlint-plugin-decision.nodes.anonymous-functions */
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

/** @hime5 oxlint-plugin-decision.nodes.line-terminator */
const LINE_TERMINATOR = /[\n\r\u2028\u2029]/u;

const headOf = (text: string, line: number, column: number): Location => {
  const width = pipe(
    text,
    Str.search(LINE_TERMINATOR),
    Option.getOrElse(() => text.length),
  );
  return { start: { line, column }, end: { line, column: column + width } };
};

/** @hime5 oxlint-plugin-decision.nodes.report-loc */
export const REPORT_LOC = {
  function: (node: AstNode, text: string): Location =>
    headOf(text, node.loc.start.line, node.loc.start.column),
  call: (node: AstNode): Location => node.loc,
  jsx: (node: AstNode): Location =>
    Option.getOrElse(Option.fromNullishOr(node.openingElement), () => node).loc,
  file: (_node: AstNode, text: string): Location => headOf(text, FIRST_LINE, FIRST_COLUMN),
} as const satisfies Readonly<Record<Target, (node: AstNode, text: string) => Location>>;
