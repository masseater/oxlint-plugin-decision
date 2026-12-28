import { Array as Arr, Match, Number as Num, Predicate, pipe } from "effect";

import type { Candidate, SyntaxNode } from "./candidate.ts";

type VisitorKeys = Candidate["context"]["sourceCode"]["visitorKeys"];

/** @hime5 oxlint-plugin-decision-preset.flags.fewest-flags */
const FEWEST_FLAGS = 2;

/** @hime5 oxlint-plugin-decision-preset.flags.no-flag */
const NO_FLAG = 0;

/** @hime5 oxlint-plugin-decision-preset.flags.one-flag */
const ONE_FLAG = 1;

/** @hime5 oxlint-plugin-decision-preset.flags.flag-names */
const FLAG_NAMES =
  /^(?:Boolean|Option|OptionFrom\w*|optional|optionalKey|UndefinedOr|NullOr|NullishOr|useState|useReducer|useRef)$/u;

/** @hime5 oxlint-plugin-decision-preset.flags.comparisons */
const COMPARISONS: ReadonlySet<string> = new Set([
  "==",
  "===",
  "!=",
  "!==",
  "<",
  "<=",
  ">",
  ">=",
  "in",
  "instanceof",
]);

const isNode = (value: unknown): value is SyntaxNode =>
  Predicate.hasProperty(value, "type") && Predicate.isString(value.type);

const childrenOf = (node: SyntaxNode, visitorKeys: VisitorKeys): readonly SyntaxNode[] => {
  const fields: Readonly<Record<string, unknown>> = { ...node };
  return pipe(
    visitorKeys[node.type] ?? [],
    Arr.flatMap((key) => Arr.ensure(fields[key])),
    Arr.filter(isNode),
  );
};

const isTruthValue = (node: SyntaxNode | null): boolean =>
  Match.value(node).pipe(
    Match.when({ type: "UnaryExpression" }, ({ operator }) => operator === "!"),
    Match.when({ type: "BinaryExpression" }, ({ operator }) => COMPARISONS.has(operator)),
    Match.when({ type: "LogicalExpression" }, ({ operator }) => operator !== "??"),
    Match.orElse(() => false),
  );

const isFlag = (node: SyntaxNode): boolean =>
  Match.value(node).pipe(
    Match.when(
      { type: Match.is("TSBooleanKeyword", "TSNullKeyword", "TSUndefinedKeyword") },
      () => true,
    ),
    Match.when({ type: "Literal" }, ({ value }) => Predicate.isBoolean(value)),
    Match.when({ type: "Identifier" }, ({ name }) => FLAG_NAMES.test(name)),
    Match.when({ type: "VariableDeclarator" }, ({ init }) => isTruthValue(init)),
    Match.when({ type: Match.is("Property", "PropertyDefinition") }, ({ value }) =>
      isTruthValue(value),
    ),
    Match.orElse(() => false),
  );

const isOptional = (node: SyntaxNode): boolean =>
  !["CallExpression", "MemberExpression"].includes(node.type) &&
  "optional" in node &&
  node.optional === true;

const ownFlags = (node: SyntaxNode): number => {
  if (isFlag(node) || isOptional(node)) {
    return ONE_FLAG;
  }
  return NO_FLAG;
};

const flagsIn = (node: SyntaxNode, visitorKeys: VisitorKeys): number =>
  pipe(
    childrenOf(node, visitorKeys),
    Arr.map((child) => flagsIn(child, visitorKeys)),
    Arr.append(ownFlags(node)),
    Num.sumAll,
  );

export const mayHoldFlags = (node: SyntaxNode, { context }: Candidate): boolean =>
  flagsIn(node, context.sourceCode.visitorKeys) >= FEWEST_FLAGS;
