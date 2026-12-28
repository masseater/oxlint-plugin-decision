import type { Context } from "@oxlint/plugins";
import { Array as Arr, Match, Number as Num, Option, String as Str, pipe } from "effect";

import type { ResolvedRule, Source, SyntaxNode } from "./match.ts";
import { FUNCTION_TYPES, snippetNodeFor, textOf } from "./nodes.ts";
import { linesText, numberedLines } from "./numbered-lines.ts";

type RuleContext = ResolvedRule["context"];

type LinesAround = Extract<RuleContext, { readonly scope: "lines" }>;

type EnclosingKind = Extract<RuleContext, { readonly scope: "enclosing" }>["kind"];

/** @hime5 oxlint-plugin-decision.snippet.default-lines */
const DEFAULT_LINES = 5;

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

const parentOf = ({ parent }: SyntaxNode): Option.Option<SyntaxNode> =>
  Option.fromNullishOr(parent);

const enclosingNode = (node: SyntaxNode, types: readonly string[]): SyntaxNode =>
  Option.match(parentOf(node), {
    onNone: () => node,
    onSome: (parent) => {
      if (parent.type === "Program") {
        return node;
      }
      if (types.includes(parent.type)) {
        return parent;
      }
      return enclosingNode(parent, types);
    },
  });

const enclosingText = (reporter: Context, node: SyntaxNode, kind: EnclosingKind): string =>
  textOf(reporter, enclosingNode(node, ENCLOSING_TYPES[kind]));

const linesAround = (
  reporter: Context,
  { loc }: SyntaxNode,
  { before = DEFAULT_LINES, after = DEFAULT_LINES }: LinesAround,
): string =>
  pipe(
    numberedLines(reporter.sourceCode.text),
    Arr.take(loc.end.line + after),
    Arr.drop(Num.decrement(loc.start.line) - before),
    linesText,
  );

const declarationOf = (node: SyntaxNode): SyntaxNode =>
  parentOf(node).pipe(
    Option.filter(({ type }) => DECLARING_TYPES.has(type)),
    Option.match({ onNone: () => node, onSome: declarationOf }),
  );

const sourceBetween = (
  { sourceCode }: Context,
  { start, end }: Pick<SyntaxNode, "end" | "start">,
): Source => ({
  snippet: Str.slice(start, end)(sourceCode.text),
  start: sourceCode.getLocFromIndex(start),
});

const commentedSourceOf = (reporter: Context, node: SyntaxNode): Option.Option<Source> => {
  const { sourceCode } = reporter;
  const named = snippetNodeFor(node);
  const { start } = declarationOf(named);
  const nearestFirst = pipe(
    sourceCode.getAllComments(),
    Arr.filter((comment) => comment.type !== "Shebang" && comment.end <= start),
    Arr.reverse,
  );
  let from = start;
  for (const comment of nearestFirst) {
    if (Str.isNonEmpty(Str.trim(Str.slice(comment.end, from)(sourceCode.text)))) {
      break;
    }
    from = comment.start;
  }
  return Option.map(
    Option.liftPredicate(from, (earliest) => earliest < start),
    (earliest) => sourceBetween(reporter, { start: earliest, end: named.end }),
  );
};

const plainSourceOf = (reporter: Context, node: SyntaxNode): Source => {
  const named = snippetNodeFor(node);
  if (named.type === "Program") {
    return sourceBetween(reporter, { start: 0, end: reporter.sourceCode.text.length });
  }
  return sourceBetween(reporter, named);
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
