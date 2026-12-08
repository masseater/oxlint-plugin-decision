import type { Context } from "@oxlint/plugins";
import { Match, Option, String as Str, Function as Fn } from "effect";

import type { DecisionRule, SelectedNode } from "./types.ts";

/**
 * Argument count at which selection is called data-first with the lint context, so Function.dual
 * can tell that call from the curried form.
 * @hime5 oxlint-plugin-decision.name.data-first-arity
 */
const DATA_FIRST_ARITY_3 = 3;

/**
 * Identifier or key that a function is assigned to when it is the initializer of a variable or the
 * value of a property, method or class field.
 */
const heldName = (node: SelectedNode): Option.Option<SelectedNode> =>
  Option.flatMap(Option.fromNullishOr(node.parent), (parent) =>
    Match.value(parent).pipe(
      Match.when({ type: "VariableDeclarator" }, (holder) =>
        Option.liftPredicate(holder.id, () => holder.init === node),
      ),
      Match.when(
        { type: Match.is("Property", "MethodDefinition", "PropertyDefinition") },
        (holder) => Option.liftPredicate(holder.key, () => holder.value === node),
      ),
      Match.orElse(() => Option.none<SelectedNode>()),
    ),
  );

/**
 * Node that names a matched function, call or JSX element: its own id or holder, the callee, or the
 * opening tag's name.
 */
const nameNodeOf = (node: SelectedNode): Option.Option<SelectedNode> =>
  Match.value(node).pipe(
    Match.when({ type: Match.is("FunctionDeclaration", "FunctionExpression") }, (fn) =>
      Option.orElse(Option.fromNullishOr(fn.id), () => heldName(fn)),
    ),
    Match.when({ type: "ArrowFunctionExpression" }, heldName),
    Match.when({ type: Match.is("CallExpression", "NewExpression") }, (call) =>
      Option.some(call.callee),
    ),
    Match.when({ type: "JSXElement" }, (element) => Option.some(element.openingElement.name)),
    Match.orElse(() => Option.none<SelectedNode>()),
  );

/**
 * Source text of the node that names a match, handed to a rule's select callback so rules can
 * filter by name.
 */
const nameOf = (node: SelectedNode, context: Context): string | undefined =>
  nameNodeOf(node).pipe(
    Option.map((name) => Str.slice(name.start, name.end)(context.sourceCode.text)),
    Option.getOrUndefined,
  );

/**
 * Applies a rule's optional select callback to a candidate node, accepting every node when the rule
 * has none.
 */
export const isSelected: {
  (node: SelectedNode, rule: DecisionRule): (context: Context) => boolean;
  (context: Context, node: SelectedNode, rule: DecisionRule): boolean;
} = Fn.dual(
  DATA_FIRST_ARITY_3,
  (context: Context, node: SelectedNode, { select }: DecisionRule): boolean =>
    Option.match(Option.fromUndefinedOr(select), {
      onNone: () => true,
      onSome: (selects) => selects(node, { name: nameOf(node, context), context }),
    }),
);
