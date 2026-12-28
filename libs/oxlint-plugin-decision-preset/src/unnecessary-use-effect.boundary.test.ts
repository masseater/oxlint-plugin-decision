import { it } from "@effect/vitest";
import { Effect } from "effect";
import type { Rule } from "vite-plus/lint/plugins";
import { RuleTester } from "vite-plus/lint/plugins-dev";

import { unnecessaryUseEffect } from "./unnecessary-use-effect.ts";

/** @hime5 oxlint-plugin-decision-preset.test.unnecessary-use-effect.probe */
const probe: Rule = {
  meta: { messages: { selected: "selected" } },
  create: (context) => ({
    CallExpression(node): void {
      if (unnecessaryUseEffect.select(node)) {
        context.report({ node, messageId: "selected" });
      }
    },
  }),
};

const runImmediately = (_name: string, body: () => void): void => {
  body();
};

/** @hime5 oxlint-plugin-decision-preset.test.unnecessary-use-effect.hooks */
type Hooks = Readonly<{ describe: typeof RuleTester.describe; it: typeof RuleTester.it }>;

/** @hime5 oxlint-plugin-decision-preset.test.unnecessary-use-effect.immediate-hooks */
const immediateHooks = Effect.sync((): Hooks => {
  const previous = { describe: RuleTester.describe, it: RuleTester.it };
  RuleTester.describe = runImmediately;
  RuleTester.it = runImmediately;
  return previous;
});

const restoreHooks = (previous: Hooks): Effect.Effect<void> =>
  Effect.sync(() => {
    RuleTester.describe = previous.describe;
    RuleTester.it = previous.it;
  });

/** @hime5 oxlint-plugin-decision-preset.test.unnecessary-use-effect.run-probe */
const runProbe = Effect.sync(() => {
  new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } }).run("selects", probe, {
    valid: [
      { code: "useState(0);" },
      { code: "effect(() => {});" },
      { code: "React.useMemo(() => 1, []);" },
      { code: "const useEffect = () => {};" },
    ],
    invalid: [
      { code: "useEffect(() => {}, []);", errors: [{ messageId: "selected" }] },
      { code: "useLayoutEffect(() => {});", errors: [{ messageId: "selected" }] },
      { code: "React.useEffect(() => {}, []);", errors: [{ messageId: "selected" }] },
    ],
  });
});

it.effect("selects only calls of an effect hook", () =>
  Effect.acquireUseRelease(immediateHooks, () => runProbe, restoreHooks),
);
