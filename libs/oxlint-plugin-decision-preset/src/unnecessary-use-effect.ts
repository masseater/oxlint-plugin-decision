import { defineDecisionRule } from "@r_masseater/oxlint-plugin-decision";
import { Option } from "effect";

type SelectedNode = Parameters<NonNullable<Parameters<typeof defineDecisionRule>[0]["select"]>>[0];

/** @hime5 oxlint-plugin-decision-preset.use-effect.hooks */
const EFFECT_HOOKS: ReadonlySet<string> = new Set(["useEffect", "useLayoutEffect"]);

const calleeNameOf = (callee: SelectedNode): Option.Option<string> => {
  if (callee.type === "Identifier") {
    return Option.some(callee.name);
  }
  if (callee.type === "MemberExpression" && callee.property.type === "Identifier") {
    return Option.some(callee.property.name);
  }
  return Option.none();
};

/** @internal */
export const callsEffectHook = (node: SelectedNode): boolean => {
  if (node.type !== "CallExpression") {
    return false;
  }
  return Option.exists(calleeNameOf(node.callee), (name) => EFFECT_HOOKS.has(name));
};

/** @hime5 oxlint-plugin-decision-preset.rule.unnecessary-use-effect */
export const unnecessaryUseEffect = defineDecisionRule({
  id: "unnecessary-use-effect",
  target: "call",
  select: callsEffectHook,
  question:
    "Does this call to useEffect or useLayoutEffect only derive a value from props or state, reset or adjust state because props or state changed, chain state updates through several effects, tell a parent component about a state change, or run something that a user's event caused, instead of synchronizing the component with a system outside React? Answer no when the effect synchronizes with an external system: it subscribes to or listens on something such as a store, an event emitter, a WebSocket or a DOM or browser event and returns a cleanup, starts and clears a timer, observes or measures the DOM, drives a non-React widget or media element, connects to a network resource, or sends an analytics event because the component was displayed. Fetching data inside an effect is not a violation when its cleanup ignores a response that arrives after the inputs changed, and setting state from the result of an external system is part of the synchronization. A violation needs everything the effect does to be computable while rendering, in an event handler, or with a key on the component.",
  message:
    "useEffectは外部システムとの同期にだけ使い、値の導出・状態の調整・イベント起因の処理は、レンダリング中かイベントハンドラーで行う。",
});
