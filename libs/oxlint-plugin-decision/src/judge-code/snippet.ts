import type { Context } from "@oxlint/plugins";
import { Array as Arr, Match, Number as Num, Option, String as Str, pipe } from "effect";

import type { ResolvedRule, SelectedNode, Source } from "./match.ts";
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
} as const satisfies Readonly<Record<EnclosingKind, readonly SelectedNode["type"][]>>;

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

const parentOf = ({ parent }: SelectedNode): Option.Option<SelectedNode> =>
  Option.fromNullishOr(parent);

const enclosingNode = (node: SelectedNode, types: readonly string[]): Option.Option<SelectedNode> =>
  Option.flatMap(parentOf(node), (parent) => {
    if (types.includes(parent.type)) {
      return Option.some(parent);
    }
    return enclosingNode(parent, types);
  });

const enclosingText = (context: Context, node: SelectedNode, kind: EnclosingKind): string =>
  Option.match(enclosingNode(node, ENCLOSING_TYPES[kind]), {
    onNone: () => context.sourceCode.text,
    onSome: (ancestor) => textOf(context, ancestor),
  });

const linesAround = (
  context: Context,
  { loc }: SelectedNode,
  { before = DEFAULT_LINES, after = DEFAULT_LINES }: LinesAround,
): string => {
  const within = { minimum: loc.start.line - before, maximum: loc.end.line + after };
  return pipe(
    numberedLines(context.sourceCode.text),
    Arr.filter(({ line }) => Num.between(line, within)),
    linesText,
  );
};

const declarationOf = (node: SelectedNode): SelectedNode =>
  parentOf(node).pipe(
    Option.filter(({ type }) => DECLARING_TYPES.has(type)),
    Option.match({ onNone: () => node, onSome: declarationOf }),
  );

/** @hime5 oxlint-plugin-decision.snippet.span */
interface Span {
  readonly start: number;
  readonly end: number;
}

const leadingStartOf = (
  text: string,
  [nearest, ...farther]: readonly Span[],
  until: number,
): Option.Option<number> =>
  Option.fromUndefinedOr(nearest).pipe(
    Option.filter(({ end }) => Str.isEmpty(Str.trim(Str.slice(end, until)(text)))),
    Option.flatMap(({ start }) =>
      Option.orElseSome(leadingStartOf(text, farther, start), () => start),
    ),
  );

const commentedTextOf = (context: Context, node: SelectedNode): Option.Option<string> => {
  const { sourceCode } = context;
  const named = snippetNodeFor(node);
  const { start } = declarationOf(named);
  const nearestFirst = pipe(
    sourceCode.getAllComments(),
    Arr.filter((comment) => comment.type !== "Shebang" && comment.end <= start),
    Arr.reverse,
  );
  return Option.map(leadingStartOf(sourceCode.text, nearestFirst, start), (from) =>
    Str.slice(from, named.end)(sourceCode.text),
  );
};

const plainTextOf = (context: Context, node: SelectedNode): string => {
  const named = snippetNodeFor(node);
  if (named.type === "Program") {
    return context.sourceCode.text;
  }
  return textOf(context, named);
};

export const sourceOf = (
  context: Context,
  node: SelectedNode,
  rule: RuleContext,
): Option.Option<Source> => {
  const alone = (): Option.Option<Source> => Option.some({ snippet: plainTextOf(context, node) });
  const within = (text: string): Option.Option<Source> =>
    Option.some({ snippet: plainTextOf(context, node), context: text });
  return Match.value(rule).pipe(
    Match.discriminatorsExhaustive("scope")({
      node: alone,
      file: () => within(context.sourceCode.text),
      comment: () => Option.map(commentedTextOf(context, node), (snippet): Source => ({ snippet })),
      lines: (around) => within(linesAround(context, node, around)),
      enclosing: ({ kind }) => within(enclosingText(context, node, kind)),
    }),
  );
};
