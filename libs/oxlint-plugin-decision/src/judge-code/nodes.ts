import type { Context, Location } from "@oxlint/plugins";
import { Array as Arr, Match, Option, Predicate, String as Str, pipe } from "effect";

import type { ResolvedRule, SyntaxNode } from "./match.ts";

type Target = ResolvedRule["target"];

/** @hime5 oxlint-plugin-decision.nodes.function-value-types */
const FUNCTION_VALUE_TYPES = ["FunctionExpression", "ArrowFunctionExpression"] as const;

/** @hime5 oxlint-plugin-decision.nodes.function-types */
export const FUNCTION_TYPES = ["FunctionDeclaration", ...FUNCTION_VALUE_TYPES] as const;

/** @hime5 oxlint-plugin-decision.nodes.target-node-types */
export const TARGET_NODE_TYPES = {
  function: FUNCTION_TYPES,
  call: ["CallExpression"],
  jsx: ["JSXElement"],
  statement: ["Program"],
  file: ["Program"],
} as const satisfies Readonly<Record<Target, readonly SyntaxNode["type"][]>>;

const holdsCode = (statement: SyntaxNode): boolean =>
  Match.value(statement).pipe(
    Match.when({ type: "ExportNamedDeclaration" }, ({ declaration }) =>
      Predicate.isNotNull(declaration),
    ),
    Match.when({ type: "ExpressionStatement" }, ({ directive }) => Predicate.isNullish(directive)),
    Match.when(
      {
        type: Match.is(
          "EmptyStatement",
          "ExportAllDeclaration",
          "ImportDeclaration",
          "TSImportEqualsDeclaration",
          "TSNamespaceExportDeclaration",
        ),
      },
      () => false,
    ),
    Match.orElse(() => true),
  );

export const matchedNodes = (target: Target, node: SyntaxNode): readonly SyntaxNode[] => {
  if (target === "statement" && node.type === "Program") {
    return pipe(node.body, Arr.filter(holdsCode));
  }
  return [node];
};

/** @hime5 oxlint-plugin-decision.nodes.holder */
interface Holder {
  readonly node: SyntaxNode;
  readonly name: SyntaxNode;
}

const holderOf = (node: SyntaxNode): Option.Option<Holder> =>
  Match.value(node.parent).pipe(
    Match.when({ type: "VariableDeclarator" }, (holder) =>
      Option.liftPredicate({ node: holder, name: holder.id }, () => holder.init === node),
    ),
    Match.when({ type: Match.is("Property", "MethodDefinition", "PropertyDefinition") }, (holder) =>
      Option.liftPredicate({ node: holder, name: holder.key }, () => holder.value === node),
    ),
    Match.orElse(() => Option.none<Holder>()),
  );

const nameNodeOf = (node: SyntaxNode): Option.Option<SyntaxNode> =>
  Match.value(node).pipe(
    Match.when({ type: Match.is(...FUNCTION_TYPES) }, (fn) =>
      Option.orElse(Option.fromNullishOr(fn.id), () =>
        Option.map(holderOf(fn), ({ name }) => name),
      ),
    ),
    Match.when({ type: Match.is("CallExpression", "NewExpression") }, (call) =>
      Option.some(call.callee),
    ),
    Match.when({ type: "JSXElement" }, (element) => Option.some(element.openingElement.name)),
    Match.when(
      { type: Match.is("ExportNamedDeclaration", "ExportDefaultDeclaration") },
      ({ declaration }) => Option.flatMap(Option.fromNullishOr(declaration), nameNodeOf),
    ),
    Match.when({ type: "VariableDeclaration" }, ({ declarations }) =>
      Option.map(Arr.head(declarations), ({ id }) => id),
    ),
    Match.when(
      {
        type: Match.is(
          "ClassDeclaration",
          "ClassExpression",
          "TSEnumDeclaration",
          "TSInterfaceDeclaration",
          "TSModuleDeclaration",
          "TSTypeAliasDeclaration",
        ),
      },
      ({ id }) => Option.fromNullishOr(id),
    ),
    Match.orElse(() => Option.none<SyntaxNode>()),
  );

export const textOf = ({ sourceCode }: Context, { start, end }: SyntaxNode): string =>
  Str.slice(start, end)(sourceCode.text);

const nameIn = (node: SyntaxNode, reporter: Context): string | undefined =>
  nameNodeOf(node).pipe(
    Option.map((name) => textOf(reporter, name)),
    Option.getOrUndefined,
  );

export const isSelected = (
  reporter: Context,
  node: SyntaxNode,
  { select }: Pick<ResolvedRule, "select">,
): boolean =>
  Option.match(Option.fromUndefinedOr(select), {
    onNone: () => true,
    onSome: (selects) => selects(node, { name: nameIn(node, reporter), context: reporter }),
  });

export const snippetNodeFor = (node: SyntaxNode): SyntaxNode =>
  Match.value(node).pipe(
    Match.when({ type: Match.is(...FUNCTION_VALUE_TYPES) }, (fn) =>
      Option.match(holderOf(fn), {
        onNone: () => node,
        onSome: (holder): SyntaxNode => holder.node,
      }),
    ),
    Match.orElse(() => node),
  );

const firstLineOf = (text: string, start: Location["start"]): Location => {
  const width = Option.getOrElse(Str.search(/$/mu)(text), () => text.length);
  return { start, end: { line: start.line, column: start.column + width } };
};

/** @hime5 oxlint-plugin-decision.nodes.underline */
type Underline = (node: SyntaxNode, text: string) => Location;

/** @hime5 oxlint-plugin-decision.nodes.underlines */
const UNDERLINES: Readonly<Record<Target, Underline>> = {
  function: ({ loc }, text) => firstLineOf(text, loc.start),
  call: ({ loc }) => loc,
  jsx: (node) => {
    if (node.type === "JSXElement") {
      return node.openingElement.loc;
    }
    return node.loc;
  },
  statement: ({ loc }, text) => firstLineOf(text, loc.start),
  file: (_node, text) => firstLineOf(text, { line: 1, column: 0 }),
};

export const reportLocOf = (reporter: Context, node: SyntaxNode, target: Target): Location =>
  UNDERLINES[target](node, textOf(reporter, node));
