import { Array as Arr, Match, Number as Num, Predicate, pipe } from "effect";

import type { Candidate, SyntaxNode } from "./candidate.ts";

type VisitorKeys = Candidate["context"]["sourceCode"]["visitorKeys"];

/** @hime5 oxlint-plugin-decision-preset.flags.fewest-flags */
const FEWEST_FLAGS = 2;

/** @hime5 oxlint-plugin-decision-preset.flags.flag-names */
const FLAG_NAMES =
  /^(?:Boolean|Option|OptionFrom\w*|optional|optionalKey|UndefinedOr|NullOr|NullishOr|useState|useReducer|useRef)$/u;

/** @hime5 oxlint-plugin-decision-preset.flags.called-flag-names */
const CALLED_FLAG_NAMES = /^(?:boolean|nullable|nullish|optionalWith)$/u;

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

const isFlagValue = (node: SyntaxNode | null): boolean =>
  Match.value(node).pipe(
    Match.when({ type: "Literal" }, ({ raw }) => raw === "null"),
    Match.when({ type: "UnaryExpression" }, ({ operator }) => operator === "!"),
    Match.when({ type: "BinaryExpression" }, ({ operator }) => COMPARISONS.has(operator)),
    Match.when({ type: "LogicalExpression" }, ({ operator }) => operator !== "??"),
    Match.orElse(() => false),
  );

const isCalledFlag = (callee: SyntaxNode): boolean =>
  Match.value(callee).pipe(
    Match.when({ type: "Identifier" }, ({ name }) => CALLED_FLAG_NAMES.test(name)),
    Match.when({ type: "MemberExpression" }, ({ property }) => isCalledFlag(property)),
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
    Match.when({ type: "CallExpression" }, ({ callee }) => isCalledFlag(callee)),
    Match.when({ type: "VariableDeclarator" }, ({ init }) => isFlagValue(init)),
    Match.when({ type: Match.is("Property", "PropertyDefinition") }, ({ value }) =>
      isFlagValue(value),
    ),
    Match.orElse(() => false),
  );

const isOptional = (node: SyntaxNode): boolean =>
  !["CallExpression", "MemberExpression"].includes(node.type) &&
  "optional" in node &&
  node.optional === true;

export const mayHoldFlags = (statement: SyntaxNode, { context }: Candidate): boolean => {
  const unread = [statement];
  let flags = 0;
  for (let node = unread.pop(); Predicate.isNotUndefined(node); node = unread.pop()) {
    if (isFlag(node) || isOptional(node)) {
      flags = Num.increment(flags);
    }
    if (flags >= FEWEST_FLAGS) {
      return true;
    }
    for (const child of childrenOf(node, context.sourceCode.visitorKeys)) {
      unread.push(child);
    }
  }
  return false;
};
