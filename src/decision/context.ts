import type { Context } from "@oxlint/plugins";
import { ancestorsBy } from "@r_masseater/lint-host/collections";
import { Array as Arr, Option, Predicate, String as Str, pipe, Function as Fn } from "effect";

import { sourceLines } from "./location.ts";
import { snippetNodeFor } from "./nodes.ts";
import type { AstNode, EnclosingKind, ResolvedRule, RuleContext } from "./types.ts";

/**
 * Argument count at which the context helpers are called data-first with the lint context, so
 * Function.dual can tell that call from the curried form.
 * @hime5 oxlint-plugin-decision.context.data-first-arity
 */
const DATA_FIRST_ARITY_3 = 3;

/**
 * How many source lines are shown above and below a flagged node when a rule asks for surrounding
 * lines without giving a count.
 * @hime5 oxlint-plugin-decision.context.default-lines
 */
const DEFAULT_LINES = 5;

/**
 * Number of the opening line of a file, since oxlint counts lines from one, used to clamp and
 * offset the excerpt window.
 * @hime5 oxlint-plugin-decision.context.first-line
 */
const FIRST_LINE = 1;

/**
 * Count of comments dropped from the end of the list on each step while walking back through the
 * comments directly above a declaration.
 * @hime5 oxlint-plugin-decision.context.last-comment-step
 */
const LAST = 1;

/**
 * Index of the end offset inside a node's range tuple, used to cut the commented snippet off where
 * the node finishes.
 * @hime5 oxlint-plugin-decision.context.range-end-index
 */
const END = 1;

/**
 * AST node types that count as the enclosing function, class or block when a rule asks to see the
 * code that surrounds a match.
 * @hime5 oxlint-plugin-decision.context.enclosing-types
 */
const ENCLOSING_TYPES: Readonly<Record<EnclosingKind, readonly string[]>> = {
  function: ["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"],
  class: ["ClassDeclaration", "ClassExpression"],
  block: ["BlockStatement", "StaticBlock", "Program"],
};

/**
 * Walks from a node up through its parent chain, giving the nearest ancestor first, so the
 * enclosing scope can be searched.
 */
const ancestorsOf = ancestorsBy((node: AstNode) => Option.fromNullishOr(node.parent));

/**
 * Source text of the nearest ancestor of the requested kind, or of the whole file when none
 * surrounds the node, sent to the model as extra context.
 */
const enclosingText = (context: Context, node: AstNode, kind: EnclosingKind): string =>
  Arr.findFirst(ancestorsOf(node), (ancestor) =>
    ENCLOSING_TYPES[kind].includes(ancestor.type),
  ).pipe(
    Option.match({
      onNone: () => context.sourceCode.text,
      onSome: (ancestor) => context.sourceCode.getText(ancestor),
    }),
  );

/**
 * Excerpt of the file around a node with line-number prefixes, clamped to the file bounds, for
 * rules whose context scope is a line window.
 */
const linesAround = (
  context: Context,
  node: AstNode,
  {
    before = DEFAULT_LINES,
    after = DEFAULT_LINES,
  }: { readonly before?: number; readonly after?: number },
): string => {
  const lines = sourceLines(context.sourceCode.text);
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

/**
 * Statement node types that wrap a declaration, climbed past so the comments above an exported or
 * declared value are found.
 * @hime5 oxlint-plugin-decision.context.declaring-parents
 */
const DECLARING_PARENTS: ReadonlySet<string> = new Set([
  "VariableDeclaration",
  "ExportNamedDeclaration",
  "ExportDefaultDeclaration",
]);

/**
 * Climbs from a node to the outermost variable or export statement that declares it, since leading
 * comments attach to that statement.
 */
const declarationOf = (node: AstNode): AstNode =>
  Option.fromNullishOr(node.parent).pipe(
    Option.filter((parent) => DECLARING_PARENTS.has(parent.type)),
    Option.match({ onNone: () => node, onSome: declarationOf }),
  );

/**
 * Start and end character offsets of a comment, the only part of a comment needed to decide whether
 * it sits directly above code.
 */
interface Span {
  readonly start: number;
  readonly end: number;
}

/**
 * Comments that sit directly above an offset with only whitespace between them, collected from the
 * last one backwards so a gap of code stops the run.
 */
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

/**
 * Source from the first comment directly above a declaration through the end of the named node, or
 * nothing when no comment precedes it.
 */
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

/**
 * Tells whether a rule wants its snippet together with the comment written above the code, which is
 * the comment context scope.
 */
const isCommented = ({ context: wanted }: ResolvedRule): boolean =>
  Predicate.isNotUndefined(wanted) && wanted.scope === "comment";

/**
 * Snippet that includes the leading comment for rules with the comment scope, so the model can
 * judge whether the comment fits the code.
 */
export const commentedSnippetOf: {
  (node: AstNode, rule: ResolvedRule): (context: Context) => Option.Option<string>;
  (context: Context, node: AstNode, rule: ResolvedRule): Option.Option<string>;
} = Fn.dual(
  DATA_FIRST_ARITY_3,
  (context: Context, node: AstNode, rule: ResolvedRule): Option.Option<string> =>
    Option.flatMap(Option.liftPredicate(rule, isCommented), () => commentedTextOf(context, node)),
);

/**
 * True when a rule needs the leading comment but the matched code has none, letting the caller
 * report it without asking a model.
 */
export const lacksComment: {
  (node: AstNode, rule: ResolvedRule): (context: Context) => boolean;
  (context: Context, node: AstNode, rule: ResolvedRule): boolean;
} = Fn.dual(
  DATA_FIRST_ARITY_3,
  (context: Context, node: AstNode, rule: ResolvedRule): boolean =>
    isCommented(rule) && Option.isNone(commentedTextOf(context, node)),
);

/**
 * Extra text sent beside the snippet according to the rule's context scope: a line window, the
 * enclosing scope or the whole file.
 */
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
