import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { outputOf } from "@r_masseater/oxlint-trial/findings";
import { installPreset, lint, makeFolder } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, no } from "@r_masseater/oxlint-trial/replies";
import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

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
  "const Zod = z.object({ isLoading: z.boolean(), isError: z.boolean() });",
  "const Row = { data: z.string().nullable(), error: z.string().nullish() };",
  "const Valibot = v.object({ data: v.nullable(v.string()), isBusy: v.boolean() });",
  "const Old = S.Struct({ data: S.optionalWith(Data, {}), error: S.optionalWith(Text, {}) });",
  "const initialState = { data: null, error: null };",
  "let data = null, error = null;",
  "const One = Struct({ data: NullOr(Data), error: UndefinedOr(Text) });",
  "const Two = Struct({ data: NullishOr(Data), error: optional(Text) });",
  "const Three = Struct({ data: OptionFromNullOr(Data), error: OptionFromOptionalKey(Text) });",
  "const useBoth = () => { const last = useRef(); const [open] = useReducer(toggle); };",
  "const differ = (one, two) => { const isOther = one !== two; const has = one in two; };",
  "const same = (one, two) => { const isSame = one == two; const isNot = one != two; };",
  "const order = (one, two) => { const isLess = one < two; const isMost = one <= two; };",
  "const last = (one, two) => { const isMore = one >= two; const isA = one instanceof two; };",
];

/** @hime5 oxlint-plugin-decision-preset.test.exclusive-status.holds-none */
const HOLDS_NONE: readonly string[] = [
  "const total = 1 + 2;",
  "interface One { isOpen: boolean }",
  "const isOpen = true;",
  "const name = user?.address?.name ?? other?.name;",
  "if (one === 1 && !two) { run(); }",
  'const users = table("users", { name: text({ nullable: true }) });',
  "const both = and(eq(one, null), eq(two, null));",
  `const sum = 0${Str.repeat(MANY_TERMS)(" + 1")};`,
];

const asksOnlyAboutFlags = Effect.fn(function* test() {
  const { env, asked } = yield* fakeProvider(answering(no));
  const config = {
    jsPlugins: ["@r_masseater/oxlint-plugin-decision-preset/plugin"],
    rules: { [`decision-preset/${exclusiveStatus.id}`]: "error" },
  };
  const cwd = yield* makeFolder({
    "oxlint.config.ts": `export default ${toJson(config)};\n`,
    "a.ts": pipe([...MAY_HOLD_FLAGS, ...HOLDS_NONE], Arr.join("\n")),
  });
  yield* installPreset(cwd);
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
