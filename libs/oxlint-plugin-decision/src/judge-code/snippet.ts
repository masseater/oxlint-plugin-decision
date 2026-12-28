import type { Context } from "@oxlint/plugins";
import { Array as Arr, Match, Number as Num, Option, String as Str, pipe } from "effect";

import type { ResolvedRule, SyntaxNode, Source } from "./match.ts";
import { FUNCTION_TYPES, snippetNodeFor, textOf } from "./nodes.ts";
import { linesText, numberedLines } from "./numbered-lines.ts";

type RuleContext = ResolvedRule["context"];

type LinesAround = Extract<RuleContext, { readonly scope: "lines" }>;

type EnclosingKind = Extract<RuleContext, { readonly scope: "enclosing" }>["kind"];

/** @hime5 oxlint-plugin-decision.snippet.default-lines */
const DEFAULT_LINES = 5;

/** @hime5 oxlint-plugin-decision.snippet.truncation-marker */
const TRUNCATION_MARKER = "/* ...truncated */";

/** @hime5 oxlint-plugin-decision.snippet.enclosing-types */
const ENCLOSING_TYPES = {
  function: FUNCTION_TYPES,
  class: ["ClassDeclaration", "ClassExpression"],
  block: ["BlockStatement", "StaticBlock", "Program"],
} as const satisfies Readonly<Record<EnclosingKind, readonly SyntaxNode["type"][]>>;

/** @hime5 oxlint-plugin-decision.snippet.declaring-types */
const DECLARING_TYPES: ReadonlySet<string> = new Set([
  "VariableDeclaration",
  "ExportNamedDeclaration",
  "ExportDefaultDeclaration",
]);

export const truncateSnippet = (text: string, maxChars: number): string => {
  if (text.length <= maxChars) {
    return text;
  }
  const kept = pipe(text, Str.takeLeft(maxChars), Str.replace(/\p{Surrogate}$/u, ""));
  return `${kept}${TRUNCATION_MARKER}`;
};

const parentOf = ({ parent }: SyntaxNode): Option.Option<SyntaxNode> =>
  Option.fromNullishOr(parent);

const enclosingNode = (node: SyntaxNode, types: readonly string[]): Option.Option<SyntaxNode> =>
  Option.flatMap(parentOf(node), (parent) => {
    if (types.includes(parent.type)) {
      return Option.some(parent);
    }
    return enclosingNode(parent, types);
  });

const enclosingText = (reporter: Context, node: SyntaxNode, kind: EnclosingKind): string =>
  Option.match(enclosingNode(node, ENCLOSING_TYPES[kind]), {
    onNone: () => reporter.sourceCode.text,
    onSome: (ancestor) => textOf(reporter, ancestor),
  });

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

const commentedTextOf = (reporter: Context, node: SyntaxNode): Option.Option<string> => {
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
  return Option.liftPredicate(Str.slice(from, named.end)(sourceCode.text), () => from < start);
};

const plainTextOf = (reporter: Context, node: SyntaxNode): string => {
  const named = snippetNodeFor(node);
  if (named.type === "Program") {
    return reporter.sourceCode.text;
  }
  return textOf(reporter, named);
};

export const sourceOf = (
  reporter: Context,
  node: SyntaxNode,
  around: RuleContext,
): Option.Option<Source> => {
  const alone = (): Option.Option<Source> => Option.some({ snippet: plainTextOf(reporter, node) });
  const within = (text: string): Option.Option<Source> =>
    Option.some({ snippet: plainTextOf(reporter, node), context: text });
  return Match.value(around).pipe(
    Match.discriminatorsExhaustive("scope")({
      node: alone,
      file: () => within(reporter.sourceCode.text),
      comment: () =>
        Option.map(commentedTextOf(reporter, node), (snippet): Source => ({ snippet })),
      lines: (lines) => within(linesAround(reporter, node, lines)),
      enclosing: ({ kind }) => within(enclosingText(reporter, node, kind)),
    }),
  );
};
