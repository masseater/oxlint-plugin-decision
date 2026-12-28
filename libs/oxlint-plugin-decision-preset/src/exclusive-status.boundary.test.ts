import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { outputOf } from "@r_masseater/oxlint-trial/findings";
import { lint, makeFolder } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, no } from "@r_masseater/oxlint-trial/replies";
import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Path, String as Str, pipe } from "effect";

import { exclusiveStatus } from "./exclusive-status.ts";

/** @hime5 oxlint-plugin-decision-preset.test.exclusive-status.many-terms */
const MANY_TERMS = 2000;

/** @hime5 oxlint-plugin-decision-preset.test.exclusive-status.may-hold-flags */
const MAY_HOLD_FLAGS: readonly string[] = [
  "interface Load { isLoading: boolean; isError: boolean }",
  "interface Item { data?: string; error?: string }",
  "type Reply = { data: string | null; error: string | undefined };",
  "const view = { isOpen: false, isBusy: true };",
  "const useLoad = () => { const [data] = useState(); const [error] = useState(); };",
  "const State = Schema.Struct({ data: Schema.optionalKey(Data), isBusy: Schema.Boolean });",
  "function read(one, two) { const isOne = one === 1; const isTwo = !two; }",
  "class Door { isOpen = this.width > 0; isLocked = this.key && this.bolt; }",
  `const Sum = [Boolean${Str.repeat(MANY_TERMS)(" + 1")}, Option];`,
  "const load = (isFirst?: number, isLast?: number) => isFirst;",
];

/** @hime5 oxlint-plugin-decision-preset.test.exclusive-status.holds-none */
const HOLDS_NONE: readonly string[] = [
  "const total = 1 + 2;",
  "interface One { isOpen: boolean }",
  "const isOpen = true;",
  "const name = user?.address?.name ?? other?.name;",
  "if (one === 1 && !two) { run(); }",
  `const sum = 0${Str.repeat(MANY_TERMS)(" + 1")};`,
];

const asksOnlyAboutFlags = Effect.fn(function* test() {
  const path = yield* Path.Path;
  const { env, asked } = yield* fakeProvider(answering(no));
  const config = {
    jsPlugins: [path.join(import.meta.dirname, "../dist/plugin.mjs")],
    rules: { [`decision-preset/${exclusiveStatus.id}`]: "error" },
  };
  const cwd = yield* makeFolder({
    "oxlint.config.ts": `export default ${toJson(config)};\n`,
    "a.ts": pipe([...MAY_HOLD_FLAGS, ...HOLDS_NONE], Arr.join("\n")),
  });
  const run = yield* lint(cwd, { env });
  const questions = yield* asked;
  const snippets = pipe(
    questions,
    Arr.map(({ snippet }) => snippet),
  );
  deepStrictEqual(new Set(snippets), new Set(MAY_HOLD_FLAGS), outputOf(run));
});

layer(nodeServices, { excludeTestServices: true })("the exclusive-status rule", (it) => {
  it.effect("asks only about statements with two or more flags", asksOnlyAboutFlags);
});
