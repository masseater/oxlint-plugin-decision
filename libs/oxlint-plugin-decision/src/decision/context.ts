import type { Context } from "@oxlint/plugins";
import { Array as Arr, MutableRef, Option, String as Str, pipe, Function as Fn } from "effect";

import { sourceLines } from "./location.ts";
import { snippetNodeFor } from "./nodes.ts";
import type { AstNode, EnclosingKind, ResolvedRule, RuleContext } from "./types.ts";

/** @hime5 oxlint-plugin-decision.context.data-first-arity */
const DATA_FIRST_ARITY_3 = 3;

/** @hime5 oxlint-plugin-decision.context.default-lines */
const DEFAULT_LINES = 5;

/** @hime5 oxlint-plugin-decision.context.first-line */
const FIRST_LINE = 1;

/** @hime5 oxlint-plugin-decision.context.last-comment-step */
const LAST = 1;

/** @hime5 oxlint-plugin-decision.context.range-end-index */
const END = 1;

/** @hime5 oxlint-plugin-decision.context.enclosing-types */
const ENCLOSING_TYPES: Readonly<Record<EnclosingKind, readonly string[]>> = {
  function: ["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"],
  class: ["ClassDeclaration", "ClassExpression"],
  block: ["BlockStatement", "StaticBlock", "Program"],
};

const enclosingNode = (node: AstNode, kind: EnclosingKind): Option.Option<AstNode> =>
  Option.fromNullishOr(node.parent).pipe(
    Option.flatMap((parent) =>
      Option.liftPredicate(parent, (candidate) =>
        ENCLOSING_TYPES[kind].includes(candidate.type),
      ).pipe(Option.orElse(() => enclosingNode(parent, kind))),
    ),
  );

const enclosingText = (context: Context, node: AstNode, kind: EnclosingKind): string =>
  enclosingNode(node, kind).pipe(
    Option.match({
      onNone: () => context.sourceCode.text,
      onSome: (ancestor) => context.sourceCode.getText(ancestor),
    }),
  );

/** @hime5 oxlint-plugin-decision.context.split-text */
interface SplitText {
  readonly text: string;
  readonly lines: readonly string[];
}

/** @hime5 oxlint-plugin-decision.context.last-split */
const lastSplit = MutableRef.make<SplitText>({ text: "", lines: [""] });

const linesOf = (text: string): readonly string[] => {
  const last = MutableRef.get(lastSplit);
  if (last.text === text) {
    return last.lines;
  }
  const lines = sourceLines(text);
  MutableRef.set(lastSplit, { text, lines });
  return lines;
};

const linesAround = (
  context: Context,
  node: AstNode,
  {
    before = DEFAULT_LINES,
    after = DEFAULT_LINES,
  }: { readonly before?: number; readonly after?: number },
): string => {
  const lines = linesOf(context.sourceCode.text);
  const first = Math.max(FIRST_LINE, node.loc.start.line - before);
  const last = Math.min(lines.length, node.loc.end.line + after);
  return pipe(
    lines,
    Arr.drop(first - FIRST_LINE),
    Arr.take(last - first + FIRST_LINE),
    Arr.map((text, index) => `L${String(first + index)}| ${text}`),
    Arr.join("\n"),
  );
};

/** @hime5 oxlint-plugin-decision.context.declaring-parents */
const DECLARING_PARENTS: ReadonlySet<string> = new Set([
  "VariableDeclaration",
  "ExportNamedDeclaration",
  "ExportDefaultDeclaration",
]);

const declarationOf = (node: AstNode): AstNode =>
  Option.fromNullishOr(node.parent).pipe(
    Option.filter((parent) => DECLARING_PARENTS.has(parent.type)),
    Option.match({ onNone: () => node, onSome: declarationOf }),
  );

/** @hime5 oxlint-plugin-decision.context.span */
interface Span {
  readonly start: number;
  readonly end: number;
}

const leadingOf = (text: string, comments: readonly Span[], until: number): readonly Span[] =>
  Option.match(Arr.last(comments), {
    onNone: () => [],
    onSome: (last) => {
      if (Str.isNonEmpty(Str.trim(Str.slice(last.end, until)(text)))) {
        return [];
      }
      return [...leadingOf(text, Arr.dropRight(comments, LAST), last.start), last];
    },
  });

const commentedTextOf = (context: Context, node: AstNode): Option.Option<string> => {
  const { text } = context.sourceCode;
  const named = snippetNodeFor(node);
  const [start] = declarationOf(named).range;
  const before = pipe(
    context.sourceCode.getAllComments(),
    Arr.filter((comment) => comment.type !== "Shebang" && comment.end <= start),
  );
  return Arr.match(leadingOf(text, before, start), {
    onEmpty: () => Option.none(),
    onNonEmpty: ([first]) => Option.some(Str.slice(first.start, named.range[END])(text)),
  });
};

const plainTextOf = (context: Context, node: AstNode): string => {
  const named = snippetNodeFor(node);
  if (named.type === "Program") {
    return context.sourceCode.text;
  }
  return context.sourceCode.getText(named);
};

export const snippetTextOf: {
  (node: AstNode, rule: ResolvedRule): (context: Context) => Option.Option<string>;
  (context: Context, node: AstNode, rule: ResolvedRule): Option.Option<string>;
} = Fn.dual(
  DATA_FIRST_ARITY_3,
  (context: Context, node: AstNode, rule: ResolvedRule): Option.Option<string> => {
    if (Option.exists(Option.fromUndefinedOr(rule.context), ({ scope }) => scope === "comment")) {
      return commentedTextOf(context, node);
    }
    return Option.some(plainTextOf(context, node));
  },
);

export const contextOf: {
  (node: AstNode, rule: RuleContext): (context: Context) => Option.Option<string>;
  (context: Context, node: AstNode, rule: RuleContext): Option.Option<string>;
} = Fn.dual(
  DATA_FIRST_ARITY_3,
  (context: Context, node: AstNode, rule: RuleContext): Option.Option<string> => {
    if (rule.scope === "lines") {
      return Option.some(linesAround(context, node, rule));
    }
    if (rule.scope === "enclosing") {
      return Option.some(enclosingText(context, node, rule.kind));
    }
    return Option.liftPredicate(context.sourceCode.text, () => rule.scope === "file");
  },
);
