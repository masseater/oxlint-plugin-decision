import type { Context, Location } from "@oxlint/plugins";
import { Array as Arr, Match, Option, Predicate, String as Str, pipe } from "effect";

import type { ResolvedRule, SyntaxNode } from "./match.ts";

type Target = ResolvedRule["target"];

/** @hime5 oxlint-plugin-decision.nodes.function-value-types */
const FUNCTION_VALUE_TYPES = ["FunctionExpression", "ArrowFunctionExpression"] as const;

/** @hime5 oxlint-plugin-decision.nodes.function-types */
export const FUNCTION_TYPES = ["FunctionDeclaration", ...FUNCTION_VALUE_TYPES] as const;

/** @hime5 oxlint-plugin-decision.nodes.typed-types */
export const TYPED_TYPES = [
  "TSAsExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
  "TSTypeAssertion",
] as const;

const isBareName = (value: SyntaxNode): boolean =>
  Match.value(value).pipe(
    Match.when({ type: Match.is(...TYPED_TYPES) }, ({ expression }) => isBareName(expression)),
    Match.orElse(({ type }) => type === "Identifier"),
  );

const holdsCode = (statement: SyntaxNode): boolean =>
  Match.value(statement).pipe(
    Match.when({ type: "ExportNamedDeclaration" }, ({ declaration }) =>
      Option.exists(Option.fromNullishOr(declaration), holdsCode),
    ),
    Match.when({ type: "ExportDefaultDeclaration" }, ({ declaration }) => !isBareName(declaration)),
    Match.when({ type: "TSExportAssignment" }, ({ expression }) => !isBareName(expression)),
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

const statementsIn = (node: SyntaxNode): readonly SyntaxNode[] => {
  if (node.type === "Program") {
    return pipe(node.body, Arr.filter(holdsCode));
  }
  return [];
};

/** @hime5 oxlint-plugin-decision.nodes.holder */
interface Holder {
  readonly node: SyntaxNode;
  readonly name: SyntaxNode;
}

const assignedNameOf = (assigned: SyntaxNode): SyntaxNode => {
  if (assigned.type === "MemberExpression") {
    return assigned.property;
  }
  return assigned;
};

const holderOf = (node: SyntaxNode): Option.Option<Holder> =>
  Match.value(node.parent).pipe(
    Match.when({ type: Match.is(...TYPED_TYPES) }, (typed): Option.Option<Holder> =>
      holderOf(typed),
    ),
    Match.when({ type: "VariableDeclarator" }, (holder) =>
      Option.liftPredicate({ node: holder, name: holder.id }, () => holder.init === node),
    ),
    Match.when(
      { type: Match.is("AccessorProperty", "MethodDefinition", "Property", "PropertyDefinition") },
      (holder) =>
        Option.liftPredicate({ node: holder, name: holder.key }, () => holder.value === node),
    ),
    Match.when({ type: "AssignmentExpression" }, (holder) =>
      Option.liftPredicate(
        { node: holder, name: assignedNameOf(holder.left) },
        () => holder.right === node,
      ),
    ),
    Match.orElse(() => Option.none<Holder>()),
  );

const declaredNameOf = (node: SyntaxNode): Option.Option<SyntaxNode> =>
  Match.value(node).pipe(
    Match.when({ type: Match.is(...FUNCTION_TYPES) }, (fn) =>
      Option.orElse(Option.fromNullishOr(fn.id), () =>
        Option.map(holderOf(fn), ({ name }) => name),
      ),
    ),
    Match.when(
      { type: Match.is("ExportNamedDeclaration", "ExportDefaultDeclaration") },
      ({ declaration }) => Option.flatMap(Option.fromNullishOr(declaration), declaredNameOf),
    ),
    Match.when({ type: "VariableDeclaration" }, ({ declarations }) =>
      Option.map(Arr.head(declarations), ({ id }) => id),
    ),
    Match.when(
      {
        type: Match.is(
          "ClassDeclaration",
          "ClassExpression",
          "TSDeclareFunction",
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

const nameNodeOf = (node: SyntaxNode): Option.Option<SyntaxNode> =>
  Match.value(node).pipe(
    Match.when({ type: "CallExpression" }, ({ callee }) => Option.some<SyntaxNode>(callee)),
    Match.when({ type: "JSXElement" }, ({ openingElement }) =>
      Option.some<SyntaxNode>(openingElement.name),
    ),
    Match.orElse(declaredNameOf),
  );

export const textOf = (
  { sourceCode }: Context,
  { start, end }: Pick<SyntaxNode, "end" | "start">,
): string => Str.slice(start, end)(sourceCode.text);

const nameText = (reporter: Context, name: SyntaxNode): string => {
  if (name.type === "Identifier") {
    return name.name;
  }
  if (
    (name.type === "ObjectPattern" || name.type === "ArrayPattern") &&
    Predicate.isNotNullish(name.typeAnnotation)
  ) {
    const { start } = name.typeAnnotation;
    return Str.trimEnd(Str.slice(name.start, start)(reporter.sourceCode.text));
  }
  return textOf(reporter, name);
};

const nameIn = (node: SyntaxNode, reporter: Context): string | undefined =>
  nameNodeOf(node).pipe(
    Option.map((name) => nameText(reporter, name)),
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

export const decoratorsOf = (node: SyntaxNode): readonly SyntaxNode[] =>
  Match.value(node).pipe(
    Match.when(
      {
        type: Match.is(
          "AccessorProperty",
          "ClassDeclaration",
          "ClassExpression",
          "MethodDefinition",
          "PropertyDefinition",
        ),
      },
      ({ decorators }): readonly SyntaxNode[] => decorators,
    ),
    Match.when(
      { type: Match.is("ExportNamedDeclaration", "ExportDefaultDeclaration") },
      ({ declaration }) =>
        Option.match(Option.fromNullishOr(declaration), {
          onNone: () => [],
          onSome: decoratorsOf,
        }),
    ),
    Match.orElse(() => []),
  );

export const firstOf = (node: SyntaxNode): SyntaxNode =>
  Option.match(Arr.head(decoratorsOf(node)), {
    onNone: () => node,
    onSome: (first) => {
      if (first.start < node.start) {
        return first;
      }
      return node;
    },
  });

const firstLineOf = (text: string, start: Location["start"]): Location => {
  const width = Option.getOrElse(Str.search(/$/mu)(text), () => text.length);
  return { start, end: { line: start.line, column: start.column + width } };
};

/** @hime5 oxlint-plugin-decision.nodes.targeting */
interface Targeting {
  readonly visited: readonly SyntaxNode["type"][];
  readonly asked: (visited: SyntaxNode) => readonly SyntaxNode[];
  readonly underlined: (asked: SyntaxNode, text: string) => Location;
}

/** @hime5 oxlint-plugin-decision.nodes.targets */
const TARGETS: Readonly<Record<Target, Targeting>> = {
  function: {
    visited: FUNCTION_TYPES,
    asked: Arr.of,
    underlined: ({ loc }, text) => firstLineOf(text, loc.start),
  },
  call: { visited: ["CallExpression"], asked: Arr.of, underlined: ({ loc }) => loc },
  jsx: {
    visited: ["JSXElement"],
    asked: Arr.of,
    underlined: (node) => {
      if (node.type === "JSXElement") {
        return node.openingElement.loc;
      }
      return node.loc;
    },
  },
  statement: {
    visited: ["Program"],
    asked: statementsIn,
    underlined: (node, text) => firstLineOf(text, firstOf(node).loc.start),
  },
  file: {
    visited: ["Program"],
    asked: Arr.of,
    underlined: (_node, text) => firstLineOf(text, { line: 1, column: 0 }),
  },
};

export const targetingOf = (target: Target): Omit<Targeting, "underlined"> => TARGETS[target];

export const reportLocOf = (reporter: Context, node: SyntaxNode, target: Target): Location => {
  const text = textOf(reporter, { start: firstOf(node).start, end: node.end });
  return TARGETS[target].underlined(node, text);
};
