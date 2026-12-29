import type { Comment, Context, Token } from "@oxlint/plugins";
import { Array as Arr, Match, Number as Num, Option, Predicate, String as Str, pipe } from "effect";

import type { ResolvedRule, Source, SyntaxNode } from "./match.ts";
import { FUNCTION_TYPES, TYPED_TYPES, decoratorsOf, firstOf, snippetNodeFor } from "./nodes.ts";

type RuleContext = ResolvedRule["context"];

type LinesAround = Extract<RuleContext, { readonly scope: "lines" }>;

/** @hime5 oxlint-plugin-decision.snippet.line-range */
interface LineRange {
  readonly above: number;
  readonly end: number;
}

/** @hime5 oxlint-plugin-decision.snippet.lines-of-file */
export interface LinesOfFile {
  readonly linesIn: (range: LineRange) => string;
}

type EnclosingKind = Extract<RuleContext, { readonly scope: "enclosing" }>["kind"];

/** @hime5 oxlint-plugin-decision.snippet.default-lines */
const DEFAULT_LINES = 5;

/** @hime5 oxlint-plugin-decision.snippet.no-line */
const NO_LINE = 0;

/** @hime5 oxlint-plugin-decision.snippet.enclosing-types */
const ENCLOSING_TYPES = {
  function: FUNCTION_TYPES,
  class: ["ClassDeclaration", "ClassExpression"],
  block: ["BlockStatement", "StaticBlock"],
} as const satisfies Readonly<Record<EnclosingKind, readonly SyntaxNode["type"][]>>;

const startOf = (node: SyntaxNode): number => firstOf(node).start;

const sourceBetween = (
  { sourceCode }: Context,
  { start, end }: Pick<SyntaxNode, "end" | "start">,
): Source => ({
  snippet: Str.slice(start, end)(sourceCode.text),
  start: sourceCode.getLocFromIndex(start),
});

const wholeSourceOf = (reporter: Context, node: SyntaxNode): Source =>
  sourceBetween(reporter, { start: startOf(node), end: node.end });

const onlyDeclaredBy = (statement: SyntaxNode): SyntaxNode =>
  Match.value(statement).pipe(
    Match.when(
      { type: Match.is("ExportNamedDeclaration", "ExportDefaultDeclaration") },
      ({ declaration }) =>
        Option.match(Option.fromNullishOr(declaration), {
          onNone: () => statement,
          onSome: onlyDeclaredBy,
        }),
    ),
    Match.when({ type: "VariableDeclaration" }, ({ declarations }) => {
      const [first, ...others] = declarations;
      if (Predicate.isNotUndefined(first) && Arr.isReadonlyArrayEmpty(others)) {
        return first;
      }
      return statement;
    }),
    Match.when(
      { type: Match.is("ChainExpression", "ExpressionStatement", "TSExportAssignment") },
      ({ expression }) => onlyDeclaredBy(expression),
    ),
    Match.orElse(() => statement),
  );

const enclosingNode = (node: SyntaxNode, types: readonly string[]): Option.Option<SyntaxNode> => {
  let inner = node;
  let outer = node.parent;
  while (Predicate.isNotNullish(outer) && outer.type !== "Program") {
    if (types.includes(outer.type)) {
      return Option.some(snippetNodeFor(outer));
    }
    inner = outer;
    outer = outer.parent;
  }
  const alone = onlyDeclaredBy(snippetNodeFor(node));
  return Option.liftPredicate(inner, () => onlyDeclaredBy(inner) !== alone);
};

const plainSourceOf = (reporter: Context, node: SyntaxNode): Source => {
  const named = snippetNodeFor(node);
  if (named.type === "Program") {
    return sourceBetween(reporter, { start: 0, end: reporter.sourceCode.text.length });
  }
  return wholeSourceOf(reporter, named);
};

const enclosingSourceOf = (reporter: Context, node: SyntaxNode, kind: EnclosingKind): Source => {
  const source = plainSourceOf(reporter, node);
  return Option.match(enclosingNode(node, ENCLOSING_TYPES[kind]), {
    onNone: () => source,
    onSome: (outer) => ({ ...source, context: wholeSourceOf(reporter, outer).snippet }),
  });
};

export const linesOf = ({ sourceCode }: Context): LinesOfFile => {
  const joined = new Map<string, string>();
  return {
    linesIn: ({ above, end }) =>
      joined.getOrInsertComputed(`${String(above)}-${String(end)}`, () =>
        pipe(sourceCode.lines.slice(above, end), Arr.join("\n")),
      ),
  };
};

const linesAround = (
  { sourceCode }: Context,
  node: SyntaxNode,
  { before = DEFAULT_LINES, after = DEFAULT_LINES, linesIn }: LinesAround & LinesOfFile,
): string => {
  const named = snippetNodeFor(node);
  const { line } = sourceCode.getLocFromIndex(startOf(named));
  return linesIn({
    above: Math.max(NO_LINE, Num.decrement(line) - before),
    end: named.loc.end.line + after,
  });
};

const leads = (node: SyntaxNode, parent: SyntaxNode): boolean =>
  Match.value(parent).pipe(
    Match.when({ type: "VariableDeclaration" }, ({ declarations }) =>
      Option.contains(Arr.head(declarations), node),
    ),
    Match.when({ type: "VariableDeclarator" }, ({ init }) => init === node),
    Match.when({ type: "AssignmentExpression" }, ({ right }) => right === node),
    Match.when(
      { type: Match.is("AccessorProperty", "PropertyDefinition") },
      ({ value }) => value === node,
    ),
    Match.when(
      {
        type: Match.is(
          ...TYPED_TYPES,
          "AwaitExpression",
          "ChainExpression",
          "ExportDefaultDeclaration",
          "ExportNamedDeclaration",
          "ExpressionStatement",
          "ReturnStatement",
          "TSExportAssignment",
          "ThrowStatement",
          "UnaryExpression",
          "YieldExpression",
        ),
      },
      () => true,
    ),
    Match.orElse(() => false),
  );

const ledFrom = (node: SyntaxNode): readonly SyntaxNode[] =>
  Option.fromNullishOr(node.parent).pipe(
    Option.filter((parent) => leads(node, parent)),
    Option.match({ onNone: () => [node], onSome: (parent) => [...ledFrom(parent), node] }),
  );

const isAttached = ({ loc }: Comment, below: Token | Comment): boolean =>
  loc.end.line >= Num.decrement(below.loc.start.line);

const topAttached = (comments: readonly Comment[], first: Token): Option.Option<Comment> => {
  const [, ...others] = comments;
  return pipe(
    Arr.zip(comments, [...others, first]),
    Arr.findLast(([comment, below]) => !isAttached(comment, below)),
    Option.match({
      onNone: () => Arr.head(comments),
      onSome: ([, below]) =>
        pipe(
          others,
          Arr.findFirst((comment) => comment === below),
        ),
    }),
  );
};

const codeEndBefore = ({ sourceCode }: Context, token: Token): number =>
  Option.match(Option.fromNullishOr(sourceCode.getTokenBefore(token)), {
    onNone: () => NO_LINE,
    onSome: ({ loc }) => loc.end.line,
  });

const withGuard = (reporter: Context, first: Token): Token =>
  Option.fromNullishOr(reporter.sourceCode.getTokenBefore(first)).pipe(
    Option.filter(
      (before) =>
        before.value === ";" &&
        before.end === first.start &&
        codeEndBefore(reporter, before) < before.loc.start.line,
    ),
    Option.getOrElse(() => first),
  );

const topCommentAbove = (reporter: Context, token: Token): Option.Option<Comment> => {
  const first = withGuard(reporter, token);
  const codeEndsAt = codeEndBefore(reporter, first);
  const own = pipe(
    reporter.sourceCode.getCommentsBefore(first),
    Arr.filter(
      ({ type, loc }) =>
        type !== "Shebang" &&
        (loc.start.line > codeEndsAt || loc.end.line === first.loc.start.line),
    ),
  );
  return topAttached(own, first);
};

const tokensToReadAbove = ({ sourceCode }: Context, node: SyntaxNode): readonly Token[] => {
  const first = Option.fromNullishOr(sourceCode.getTokenByRangeStart(startOf(node)));
  const afterDecorators = pipe(
    decoratorsOf(node),
    Arr.map(({ end }) =>
      Option.flatMapNullishOr(first, (token) =>
        sourceCode.getTokenAfter(token, ({ start }) => start >= end),
      ),
    ),
  );
  return pipe([first, ...afterDecorators], Arr.getSomes);
};

const commentedSourceOf = (reporter: Context, node: SyntaxNode): Option.Option<Source> => {
  const named = snippetNodeFor(node);
  const commentAbove = (led: SyntaxNode): Option.Option<Comment> =>
    pipe(
      tokensToReadAbove(reporter, led),
      Arr.findFirst((first) => topCommentAbove(reporter, first)),
    );
  return pipe(
    [...ledFrom(named), node],
    Arr.findFirst(commentAbove),
    Option.map((comment) =>
      sourceBetween(reporter, {
        start: Math.min(comment.start, startOf(named)),
        end: named.end,
      }),
    ),
  );
};

export const sourceOf = (
  reporter: Context,
  node: SyntaxNode,
  { around, linesIn }: LinesOfFile & { readonly around: RuleContext },
): Option.Option<Source> => {
  const alone = (): Option.Option<Source> => Option.some(plainSourceOf(reporter, node));
  const within = (context: string): Option.Option<Source> =>
    Option.some({ ...plainSourceOf(reporter, node), context });
  return Match.value(around).pipe(
    Match.discriminatorsExhaustive("scope")({
      node: alone,
      file: () => within(reporter.sourceCode.text),
      comment: () => commentedSourceOf(reporter, node),
      lines: (lines) => within(linesAround(reporter, node, { ...lines, linesIn })),
      enclosing: ({ kind }) => Option.some(enclosingSourceOf(reporter, node, kind)),
    }),
  );
};
