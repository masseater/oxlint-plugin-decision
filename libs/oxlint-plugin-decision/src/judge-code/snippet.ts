import type { Comment, Context, Token } from "@oxlint/plugins";
import { Array as Arr, Match, Number as Num, Option, Predicate, String as Str, pipe } from "effect";

import type { ResolvedRule, Source, SyntaxNode } from "./match.ts";
import { FUNCTION_TYPES, snippetNodeFor } from "./nodes.ts";
import { linesText, numbered } from "./numbered-lines.ts";

type RuleContext = ResolvedRule["context"];

type LinesAround = Extract<RuleContext, { readonly scope: "lines" }>;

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

/** @hime5 oxlint-plugin-decision.snippet.declaring-types */
const DECLARING_TYPES: ReadonlySet<string> = new Set([
  "VariableDeclaration",
  "ExportNamedDeclaration",
  "ExportDefaultDeclaration",
]);

const decoratorsOf = (node: SyntaxNode): readonly SyntaxNode[] =>
  Match.value(node).pipe(
    Match.when(
      { type: Match.is("ClassDeclaration", "ClassExpression") },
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

const startOf = (node: SyntaxNode): number =>
  Math.min(
    node.start,
    ...pipe(
      decoratorsOf(node),
      Arr.map(({ start }) => start),
    ),
  );

const sourceBetween = (
  { sourceCode }: Context,
  { start, end }: Pick<SyntaxNode, "end" | "start">,
): Source => ({
  snippet: Str.slice(start, end)(sourceCode.text),
  start: sourceCode.getLocFromIndex(start),
});

const wholeSourceOf = (reporter: Context, node: SyntaxNode): Source =>
  sourceBetween(reporter, { start: startOf(node), end: node.end });

const enclosingNode = (node: SyntaxNode, types: readonly string[]): SyntaxNode => {
  let inner = node;
  let outer = node.parent;
  while (Predicate.isNotNullish(outer) && outer.type !== "Program") {
    if (types.includes(outer.type)) {
      return outer;
    }
    inner = outer;
    outer = outer.parent;
  }
  return inner;
};

const enclosingText = (reporter: Context, node: SyntaxNode, kind: EnclosingKind): string =>
  wholeSourceOf(reporter, enclosingNode(node, ENCLOSING_TYPES[kind])).snippet;

const linesAround = (
  { sourceCode }: Context,
  node: SyntaxNode,
  { before = DEFAULT_LINES, after = DEFAULT_LINES }: LinesAround,
): string => {
  const { line } = sourceCode.getLocFromIndex(startOf(node));
  const linesAbove = Math.max(NO_LINE, Num.decrement(line) - before);
  const shown = sourceCode.lines.slice(linesAbove, node.loc.end.line + after);
  return linesText(numbered(shown, linesAbove));
};

const declarationOf = (node: SyntaxNode): SyntaxNode =>
  Option.fromNullishOr(node.parent).pipe(
    Option.filter(({ type }) => DECLARING_TYPES.has(type)),
    Option.match({ onNone: () => node, onSome: declarationOf }),
  );

const commentsAbove = ({ sourceCode }: Context, first: Token): readonly Comment[] => {
  const codeEndsAt = Option.match(Option.fromNullishOr(sourceCode.getTokenBefore(first)), {
    onNone: () => NO_LINE,
    onSome: ({ loc }) => loc.end.line,
  });
  return pipe(
    sourceCode.getCommentsBefore(first),
    Arr.filter(
      ({ type, loc }) =>
        type !== "Shebang" &&
        (loc.start.line > codeEndsAt || loc.end.line === first.loc.start.line),
    ),
  );
};

const commentedSourceOf = (reporter: Context, node: SyntaxNode): Option.Option<Source> => {
  const named = snippetNodeFor(node);
  const start = startOf(declarationOf(named));
  return Option.fromNullishOr(reporter.sourceCode.getTokenByRangeStart(start)).pipe(
    Option.flatMap((first) => Arr.head(commentsAbove(reporter, first))),
    Option.map((comment) => sourceBetween(reporter, { start: comment.start, end: named.end })),
  );
};

const plainSourceOf = (reporter: Context, node: SyntaxNode): Source => {
  const named = snippetNodeFor(node);
  if (named.type === "Program") {
    return sourceBetween(reporter, { start: 0, end: reporter.sourceCode.text.length });
  }
  return wholeSourceOf(reporter, named);
};

export const sourceOf = (
  reporter: Context,
  node: SyntaxNode,
  around: RuleContext,
): Option.Option<Source> => {
  const alone = (): Option.Option<Source> => Option.some(plainSourceOf(reporter, node));
  const within = (context: string): Option.Option<Source> =>
    Option.some({ ...plainSourceOf(reporter, node), context });
  return Match.value(around).pipe(
    Match.discriminatorsExhaustive("scope")({
      node: alone,
      file: () => within(reporter.sourceCode.text),
      comment: () => commentedSourceOf(reporter, node),
      lines: (lines) => within(linesAround(reporter, node, lines)),
      enclosing: ({ kind }) => within(enclosingText(reporter, node, kind)),
    }),
  );
};
