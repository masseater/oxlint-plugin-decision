import { Array as Arr, Match, Option, Predicate, pipe } from "effect";

import type { SelectedNode } from "#/entities/decision/index.ts";

import { containing, dualSelect, identifierOf, ofType } from "./select.ts";
import type { DualSelect, NodeTest } from "./select.ts";

const isPlaceholderValue = ofType(
  "Literal",
  "TemplateLiteral",
  "ArrayExpression",
  "ObjectExpression",
);

const isFallbackOperator: NodeTest = (node) =>
  Match.value(node).pipe(
    Match.when({ type: "LogicalExpression", operator: "??" }, () => true),
    Match.when({ type: "LogicalExpression", operator: "||" }, (logical) =>
      isPlaceholderValue(logical.right),
    ),
    Match.when({ type: "AssignmentExpression", operator: "??=" }, () => true),
    Match.when({ type: "AssignmentExpression", operator: "||=" }, () => true),
    Match.orElse(() => false),
  );

const isTypeofCheck: NodeTest = (node) =>
  Match.value(node).pipe(
    Match.when({ type: "UnaryExpression", operator: "typeof" }, () => true),
    Match.orElse(() => false),
  );

const isConstAssertion = (annotation: SelectedNode): boolean =>
  Match.value(annotation).pipe(
    Match.when(
      { type: "TSTypeReference", typeName: { type: "Identifier", name: "const" } },
      () => true,
    ),
    Match.orElse(() => false),
  );

const isCast: NodeTest = (node) =>
  Match.value(node).pipe(
    Match.when({ type: "TSAsExpression" }, (cast) => !isConstAssertion(cast.typeAnnotation)),
    Match.when({ type: "TSTypeAssertion" }, () => true),
    Match.when({ type: "TSNonNullExpression" }, () => true),
    Match.orElse(() => false),
  );

const bodyOf = (node: SelectedNode): Option.Option<SelectedNode> =>
  Match.value(node).pipe(
    Match.when({ type: "FunctionDeclaration" }, (fn) => Option.fromNullishOr(fn.body)),
    Match.when({ type: "FunctionExpression" }, (fn) => Option.fromNullishOr(fn.body)),
    Match.when({ type: "ArrowFunctionExpression" }, (fn) => Option.some(fn.body)),
    Match.orElse(() => Option.none()),
  );

const statementsOf = (body: SelectedNode): readonly SelectedNode[] =>
  Match.value(body).pipe(
    Match.when({ type: "BlockStatement" }, (block) => block.body),
    Match.orElse((expression) => [expression]),
  );

const ONE_STATEMENT = 1;

const isCall = ofType("CallExpression", "NewExpression");

const parentOf = (node: SelectedNode): Option.Option<SelectedNode> =>
  Option.fromNullishOr(node.parent);

const isArgument = (node: SelectedNode): boolean => Option.exists(parentOf(node), isCall);

const isOptionOfCall = (node: SelectedNode): boolean =>
  parentOf(node).pipe(
    Option.filter(ofType("Property")),
    Option.flatMap(parentOf),
    Option.filter(ofType("ObjectExpression")),
    Option.exists(isArgument),
  );

const isCallback: NodeTest = Predicate.or(isArgument, isOptionOfCall);

export const isDeclared: NodeTest = Predicate.not(isCallback);

const isShort: NodeTest = (node) =>
  Option.exists(bodyOf(node), (body) => statementsOf(body).length <= ONE_STATEMENT);

const hasAtMostOneStatement: NodeTest = Predicate.and(isDeclared, isShort);

const expressionOf = (statement: SelectedNode): Option.Option<SelectedNode> =>
  Match.value(statement).pipe(
    Match.when({ type: "ReturnStatement" }, (returned) => Option.fromNullishOr(returned.argument)),
    Match.when({ type: "ExpressionStatement" }, (expression) => Option.some(expression.expression)),
    Match.orElse((other) => Option.some(other)),
  );

const awaitedOf = (expression: SelectedNode): SelectedNode =>
  Match.value(expression).pipe(
    Match.when({ type: "AwaitExpression" }, (awaited) => awaited.argument),
    Match.orElse((plain) => plain),
  );

const isForwardingStatement = (statements: readonly SelectedNode[]): boolean =>
  Arr.head(statements).pipe(
    Option.flatMap(expressionOf),
    Option.exists((expression) => awaitedOf(expression).type === "CallExpression"),
  );

const isSingleCall: NodeTest = (node) =>
  Option.exists(bodyOf(node), (body) => isForwardingStatement(statementsOf(body)));

const paramsOf = (node: SelectedNode): readonly SelectedNode[] =>
  Match.value(node).pipe(
    Match.when({ type: "FunctionDeclaration" }, (fn) => fn.params),
    Match.when({ type: "FunctionExpression" }, (fn) => fn.params),
    Match.when({ type: "ArrowFunctionExpression" }, (fn) => fn.params),
    Match.orElse(() => []),
  );

const nameOf = (node: SelectedNode): Option.Option<string> =>
  Match.value(node).pipe(
    Match.when({ type: "SpreadElement" }, (spread) => identifierOf(spread.argument)),
    Match.when({ type: "RestElement" }, (rest) => identifierOf(rest.argument)),
    Match.orElse((plain) => identifierOf(plain)),
  );

const argumentsOf = (node: SelectedNode): Option.Option<readonly SelectedNode[]> =>
  bodyOf(node).pipe(
    Option.flatMap((body) => Arr.head(statementsOf(body))),
    Option.flatMap(expressionOf),
    Option.map(awaitedOf),
    Option.flatMap((expression) =>
      Match.value(expression).pipe(
        Match.when({ type: "CallExpression" }, (call) => Option.some(call.arguments)),
        Match.orElse(() => Option.none()),
      ),
    ),
  );

const isForwardedArgument =
  (names: readonly string[]) =>
  (argument: SelectedNode): boolean =>
    Match.value(argument).pipe(
      Match.when({ type: "Literal" }, () => true),
      Match.orElse((other) => Option.exists(nameOf(other), (name) => names.includes(name))),
    );

const passesExactly = (names: readonly string[]): Predicate.Predicate<readonly SelectedNode[]> =>
  Predicate.and(
    (passed) =>
      pipe(
        passed,
        Arr.every((argument) => isForwardedArgument(names)(argument)),
      ),
    (passed) => {
      const passedNames = Arr.getSomes(
        pipe(
          passed,
          Arr.map((argument) => nameOf(argument)),
        ),
      );
      return pipe(
        names,
        Arr.every((name) => passedNames.includes(name)),
      );
    },
  );

const passesParamsUnchanged: NodeTest = (node) =>
  pipe(
    paramsOf(node),
    Arr.map((param) => nameOf(param)),
    Option.all,
    Option.exists((names) => Option.exists(argumentsOf(node), passesExactly(names))),
  );

export const forwardsOneCall: NodeTest = Predicate.and(
  Predicate.and(hasAtMostOneStatement, isSingleCall),
  passesParamsUnchanged,
);

const declaredTypeOf = (param: SelectedNode): Option.Option<SelectedNode> =>
  Match.value(param).pipe(
    Match.when({ type: "AssignmentPattern" }, (assigned) => declaredTypeOf(assigned.left)),
    Match.when({ type: "TSParameterProperty" }, (property) => declaredTypeOf(property.parameter)),
    Match.when({ typeAnnotation: { type: "TSTypeAnnotation" } }, (typed) =>
      Option.some(typed.typeAnnotation.typeAnnotation),
    ),
    Match.orElse(() => Option.none()),
  );

const isOpenType = ofType("TSUnknownKeyword", "TSAnyKeyword");

const hasNarrowParameter: NodeTest = (node) =>
  pipe(
    paramsOf(node),
    Arr.some((param) => Option.exists(declaredTypeOf(param), Predicate.not(isOpenType))),
  );

const typeParameterNamesOf = (node: SelectedNode): readonly string[] =>
  Match.value(node).pipe(
    Match.when({ typeParameters: { type: "TSTypeParameterDeclaration" } }, (generic) =>
      pipe(
        generic.typeParameters.params,
        Arr.map((parameter) => parameter.name.name),
      ),
    ),
    Match.orElse(() => []),
  );

const referencedNameOf = (type: SelectedNode): Option.Option<string> =>
  Match.value(type).pipe(
    Match.when({ type: "TSTypeReference", typeName: { type: "Identifier" } }, (reference) =>
      Option.some(reference.typeName.name),
    ),
    Match.orElse(() => Option.none()),
  );

const isGenericParameter = (node: SelectedNode, param: SelectedNode): boolean =>
  declaredTypeOf(param).pipe(
    Option.flatMap(referencedNameOf),
    Option.exists((name) => typeParameterNamesOf(node).includes(name)),
  );

const returnedOf = (node: SelectedNode): Option.Option<SelectedNode> =>
  Option.flatMap(bodyOf(node), (body) =>
    Option.flatMap(Arr.head(statementsOf(body)), expressionOf),
  );

const returnedNameOf = (node: SelectedNode): Option.Option<string> =>
  Option.flatMap(returnedOf(node), identifierOf);

const returnsParameter = (node: SelectedNode, param: SelectedNode): boolean =>
  Option.exists(
    Option.all([returnedNameOf(node), identifierOf(param)]),
    ([returned, given]) => returned === given,
  );

const ONE_PARAMETER = 1;

const onlyParameterOf = (node: SelectedNode): Option.Option<SelectedNode> =>
  Option.liftPredicate(paramsOf(node), (params) => params.length === ONE_PARAMETER).pipe(
    Option.flatMap(Arr.head),
  );

const isGenericIdentity: NodeTest = (node) =>
  onlyParameterOf(node).pipe(
    Option.filter((param) => isGenericParameter(node, param)),
    Option.exists((param) => returnsParameter(node, param)),
  );

export const mayBePlaceholder: NodeTest = Predicate.and(
  hasAtMostOneStatement,
  Predicate.not(isGenericIdentity),
);

const isGuard: NodeTest = Predicate.or(
  ofType("IfStatement", "ConditionalExpression", "ChainExpression", "TryStatement"),
  isTypeofCheck,
);

export const hasGuard: NodeTest = Predicate.and(hasNarrowParameter, containing(isGuard));

const isFallback: NodeTest = Predicate.or(isFallbackOperator, ofType("AssignmentPattern"));

export const hasFallback: DualSelect = dualSelect(containing(isFallback));

export const hasCast: DualSelect = dualSelect(containing(isCast));
