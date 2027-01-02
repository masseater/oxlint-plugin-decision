import { Array as Arr, Match, Option, Predicate, Schema, pipe } from "effect";

import type { Candidate, SyntaxNode } from "./candidate.ts";

type VisitorKeys = Candidate["context"]["sourceCode"]["visitorKeys"];

/** @hime5 oxlint-plugin-decision-preset.flags.fewest-flags */
const FEWEST_FLAGS = 2;

/** @hime5 oxlint-plugin-decision-preset.flags.flag-names */
const FLAG_NAMES =
  /^(?:Boolean|Option|OptionFrom\w*|optional|optionalKey|UndefinedOr|NullOr|NullishOr|useState|useReducer|useRef)$/u;

/** @hime5 oxlint-plugin-decision-preset.flags.called-flag-names */
const CALLED_FLAG_NAMES = /^(?:boolean|nullable|nullish|Optional|optionalWith)$/u;

/** @hime5 oxlint-plugin-decision-preset.flags.state-holder-names */
const STATE_HOLDER_NAMES = /^(?:ref|shallowRef|signal|createSignal|\$state)$/u;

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

/** @hime5 oxlint-plugin-decision-preset.flags.declaring-types */
const DECLARING_TYPES: ReadonlySet<string> = new Set([
  "AccessorProperty",
  "AssignmentExpression",
  "Property",
  "PropertyDefinition",
  "TSAbstractAccessorProperty",
  "TSAbstractPropertyDefinition",
  "TSIndexSignature",
  "TSPropertySignature",
  "TSTypeAliasDeclaration",
  "VariableDeclarator",
]);

/** @hime5 oxlint-plugin-decision-preset.flags.declaring-keys */
const DECLARING_KEYS: ReadonlySet<string> = new Set([
  "elementTypes",
  "elements",
  "params",
  "returnType",
]);

/** @hime5 oxlint-plugin-decision-preset.flags.type-lists */
const TYPE_LISTS: ReadonlySet<string> = new Set([
  "TSTypeParameterDeclaration",
  "TSTypeParameterInstantiation",
]);

/** @hime5 oxlint-plugin-decision-preset.flags.unread-types */
const UNREAD_TYPES: ReadonlySet<string> = new Set([
  "AwaitExpression",
  "CallExpression",
  "Identifier",
  "MemberExpression",
]);

/** @hime5 oxlint-plugin-decision-preset.flags.owned */
interface Owned {
  readonly node: SyntaxNode;
  readonly owner: Option.Option<SyntaxNode>;
}

const isNode = Schema.is(
  Schema.declare(
    (value): value is SyntaxNode =>
      Predicate.hasProperty(value, "type") && Predicate.isString(value.type),
  ),
);

const isDeclared = (child: SyntaxNode, key: string, parent: SyntaxNode): boolean =>
  DECLARING_TYPES.has(child.type) || (DECLARING_KEYS.has(key) && !TYPE_LISTS.has(parent.type));

const ownerIn = (
  { node: parent, owner }: Owned,
  key: string,
  child: SyntaxNode,
): Owned["owner"] => {
  if (isDeclared(child, key, parent)) {
    return Option.some(child);
  }
  if (["BlockStatement", "TSTypeParameterDeclaration"].includes(child.type)) {
    return Option.none();
  }
  return owner;
};

const childrenOf = (parent: Owned, visitorKeys: VisitorKeys): readonly Owned[] => {
  const fields: Readonly<Record<string, unknown>> = { ...parent.node };
  return pipe(
    visitorKeys[parent.node.type] ?? [],
    Arr.flatMap((key) =>
      pipe(
        Arr.ensure(fields[key]),
        Arr.filter(isNode),
        Arr.map((node) => ({ node, owner: ownerIn(parent, key, node) })),
      ),
    ),
  );
};

const writtenIn = (node: SyntaxNode): SyntaxNode => {
  if ("expression" in node && isNode(node.expression)) {
    return writtenIn(node.expression);
  }
  if (node.type === "AssignmentExpression" && node.operator === "=") {
    return writtenIn(node.right);
  }
  return node;
};

const isFlagValue = (value: SyntaxNode | null): boolean =>
  Option.exists(Option.fromNullOr(value), (node) =>
    Match.value(writtenIn(node)).pipe(
      Match.when(
        { type: "Literal" },
        (literal) => literal.raw === "null" || Predicate.isBoolean(literal.value),
      ),
      Match.when({ type: "Identifier" }, ({ name }) => name === "undefined"),
      Match.when({ type: "UnaryExpression" }, ({ operator }) => operator === "!"),
      Match.when({ type: "BinaryExpression" }, ({ operator }) => COMPARISONS.has(operator)),
      Match.when(
        { type: "LogicalExpression", operator: "||" },
        ({ right }) => isFlagValue(right) || UNREAD_TYPES.has(writtenIn(right).type),
      ),
      Match.when(
        { type: "LogicalExpression" },
        ({ operator, right }) => operator === "&&" || isFlagValue(right),
      ),
      Match.when(
        { type: "ConditionalExpression" },
        ({ consequent, alternate }) => isFlagValue(consequent) || isFlagValue(alternate),
      ),
      Match.orElse(() => false),
    ),
  );

const lastValueOf = (node: SyntaxNode): SyntaxNode => {
  const written = writtenIn(node);
  if (written.type === "LogicalExpression") {
    return written.right;
  }
  return written;
};

const isCalledFlag = (callee: SyntaxNode): boolean =>
  Match.value(callee).pipe(
    Match.when({ type: "Identifier" }, ({ name }) => CALLED_FLAG_NAMES.test(name)),
    Match.when({ type: "MemberExpression" }, ({ property }) => isCalledFlag(property)),
    Match.orElse(() => false),
  );

const holdsState = (callee: SyntaxNode): boolean =>
  callee.type === "Identifier" && STATE_HOLDER_NAMES.test(callee.name);

const isFlag = (node: SyntaxNode): boolean =>
  Match.value(node).pipe(
    Match.when(
      { type: Match.is("TSBooleanKeyword", "TSNullKeyword", "TSUndefinedKeyword") },
      () => true,
    ),
    Match.when({ type: "Literal" }, ({ value }) => Predicate.isBoolean(value)),
    Match.when({ type: "Identifier" }, ({ name }) => FLAG_NAMES.test(name)),
    Match.when(
      { type: "CallExpression" },
      ({ callee }) => isCalledFlag(callee) || holdsState(callee),
    ),
    Match.when({ type: "VariableDeclarator" }, ({ init }) => isFlagValue(init)),
    Match.whenOr(
      { type: "AssignmentExpression", operator: "=" },
      { type: "AssignmentPattern" },
      ({ right }) => isFlagValue(lastValueOf(right)),
    ),
    Match.when(
      { type: Match.is("AccessorProperty", "Property", "PropertyDefinition") },
      ({ value }) => isFlagValue(value),
    ),
    Match.orElse(() => false),
  );

const isOptional = (node: SyntaxNode): boolean =>
  !["CallExpression", "MemberExpression"].includes(node.type) &&
  "optional" in node &&
  node.optional === true;

const declaresAlone = (node: SyntaxNode): boolean =>
  isOptional(node) || (node.type === "CallExpression" && isCalledFlag(node.callee));

const flagIn = ({ node, owner }: Owned): Option.Option<SyntaxNode> =>
  Option.liftPredicate(node, () => isFlag(node) || isOptional(node)).pipe(
    Option.flatMap((flag) => Option.orElse(owner, () => Option.liftPredicate(flag, declaresAlone))),
  );

const nodesIn = function* nodesIn(
  statement: SyntaxNode,
  visitorKeys: VisitorKeys,
): Generator<Owned> {
  const owner = Option.liftPredicate(statement, ({ type }) => DECLARING_TYPES.has(type));
  const unread: Owned[] = [{ node: statement, owner }];
  for (let next = unread.pop(); Predicate.isNotUndefined(next); next = unread.pop()) {
    yield next;
    for (const child of childrenOf(next, visitorKeys)) {
      unread.push(child);
    }
  }
};

export const mayHoldFlags = (statement: SyntaxNode, { context }: Candidate): boolean => {
  const flags = new Set<SyntaxNode>();
  for (const owned of nodesIn(statement, context.sourceCode.visitorKeys)) {
    Option.map(flagIn(owned), (flag) => flags.add(flag));
    if (flags.size >= FEWEST_FLAGS) {
      return true;
    }
  }
  return false;
};
