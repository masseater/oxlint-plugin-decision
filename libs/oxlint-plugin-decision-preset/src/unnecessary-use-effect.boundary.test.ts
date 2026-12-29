import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { outputOf } from "@r_masseater/oxlint-trial/findings";
import { installPreset, lint, makeFolder } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, no } from "@r_masseater/oxlint-trial/replies";
import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, pipe } from "effect";

import { unnecessaryUseEffect } from "./unnecessary-use-effect.ts";

/** @hime5 oxlint-plugin-decision-preset.test.unnecessary-use-effect.effect-calls */
const EFFECT_CALLS: readonly string[] = [
  "useEffect(() => {}, [])",
  "useLayoutEffect(() => {})",
  "React.useEffect(() => {}, [])",
];

/** @hime5 oxlint-plugin-decision-preset.test.unnecessary-use-effect.other-code */
const OTHER_CODE: readonly string[] = [
  "useState(0)",
  "effect(() => {})",
  "React.useMemo(() => 1, [])",
  "const useEffect = () => {}",
  "make()()",
  "class Own { #useEffect() {} run() { this.#useEffect(); } }",
];

const asksOnlyAboutEffects = Effect.fn(function* test() {
  const { env, asked } = yield* fakeProvider(answering(no));
  const config = {
    jsPlugins: ["@r_masseater/oxlint-plugin-decision-preset/plugin"],
    rules: { [`decision-preset/${unnecessaryUseEffect.id}`]: "error" },
  };
  const cwd = yield* makeFolder({
    "oxlint.config.ts": `export default ${toJson(config)};\n`,
    "a.tsx": pipe([...EFFECT_CALLS, ...OTHER_CODE], Arr.join(";\n")),
  });
  yield* installPreset(cwd);
  const run = yield* lint(cwd, { env });
  const questions = yield* asked;
  const snippets = pipe(
    questions,
    Arr.map(({ snippet }) => snippet),
  );
  deepStrictEqual(new Set(snippets), new Set(EFFECT_CALLS), outputOf(run));
});

layer(nodeServices, { excludeTestServices: true })("the unnecessary-use-effect rule", (it) => {
  it.effect("asks only about calls of an effect hook", asksOnlyAboutEffects);
});
