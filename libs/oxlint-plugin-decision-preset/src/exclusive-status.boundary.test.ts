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
  "const Settled = { data: ok ? body : null, error: ok ? null : reason };",
  "const Given = { data: body.data ?? null, error: body.error ?? undefined };",
  "class Kept { constructor(r) { this.data = r.data ?? null; this.error = r.error || null; } }",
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
  "interface Query { data?: { isLoading: boolean; isError: boolean } }",
  "const useAsk = () => { const [state] = useState<{ isOpen: boolean; isBusy: boolean }>(); };",
  "const Reply = z.object({ isLoading: z.boolean(), isError: z.boolean() }).nullable();",
  "const readBoth = ([isOpen = false, isBusy = false]) => isOpen;",
  "class Loader { constructor() { this.data = null; this.error = null; } }",
  "class Runner { constructor() { this.isBusy = !one; this.hasFailed = one > two; } }",
  "class Trio { constructor() { this.data = null; this.isLoading = true; } }",
  "const unset = { data: undefined, error: undefined };",
  "const View = ({ isLoading = false, error = null }) => isLoading;",
  "function fill(data = null, error = undefined) {}",
  "function show<S extends { isLoading: boolean; isError: boolean }>(state: S) {}",
  "class Fetched { accessor data = null; accessor error = null; }",
  "class Panel { accessor isOpen = this.width > 0; accessor isBusy = !this.idle; }",
  "abstract class Both { abstract isOpen: boolean; abstract isBusy: boolean; }",
  "abstract class Slots { abstract accessor isOpen: boolean; abstract accessor isBusy: boolean; }",
  "interface Gate { isOpen(): boolean; isBusy(): boolean }",
  "const cast = reactive({ data: null as any, error: null satisfies Gone });",
  "const angled = { data: <any>null, error: <any>undefined };",
  "class Asserted { data = null!; error = undefined!; }",
  "class Assigned { constructor() { this.data = null as any; this.error = null as any; } }",
  "class Cleared { constructor() { this.data = this.error = null; } }",
  "class Stopped { constructor() { this.isBusy = this.hasFailed = false; } }",
  "const Loading = { isBusy: one.loading || two.fetching, isOff: one || two() };",
  "const Waiting = { isBusy: one || two, isOff: one || (await two()) };",
  "const Fallback = { isBusy: one || false, isOff: one || !two };",
  "type OpenOrBusy = { isOpen: boolean } | { isBusy: boolean };",
  "type Pair = [boolean, boolean];",
  "const useVue = () => { const data = ref(null); const error = shallowRef(); };",
  "const useMixed = () => { const data = ref<Data>(); const isLoading = ref(false); };",
  "function Solid() { const [data] = createSignal(null); const [error] = createSignal(); }",
  "class Runes { data = $state(null); error = $state(null); }",
  "class Signals { data = signal(null); error = signal(null); }",
  "const Box = Type.Object({ data: Type.Optional(Data), error: Type.Optional(Text) });",
  "make((table) => { table.boolean('is_running'); table.boolean('has_failed'); });",
  "make((table) => { table.text('data').nullable(); table.text('error').nullable(); });",
];

/** @hime5 oxlint-plugin-decision-preset.test.exclusive-status.holds-none */
const HOLDS_NONE: readonly string[] = [
  "const either = { data: ok ? body : other, error: ok ? other : body };",
  "const total = 1 + 2;",
  "interface One { isOpen: boolean }",
  "const isOpen = true;",
  "const nothing = null as any;",
  "const Server = { host: env.HOST || 'x', port: env.PORT || 80 };",
  "class Client { host = env.HOST || 'x'; port = (env.PORT || 80) as number; }",
  "const waitMs = env.WAIT || 60 * 1000, retries = env.RETRIES || -1;",
  "const Lists = { ids: env.IDS || [], names: env.NAMES || ({} as Names) };",
  "class Port { constructor(o) { this.a = (o.a || 'x') as string; this.b = (o.b || 80) as number; } }",
  "class Twice { constructor(o) { this.a = this.b = o.a || 'x'; this.c = this.d = o.c || 80; } }",
  "const name = user?.address?.name ?? other?.name;",
  "if (one === 1 && !two) { run(); }",
  'const users = table("users", { name: text({ nullable: true }) });',
  "const both = and(eq(one, null), eq(two, null));",
  "interface Props { label: string; disabled?: boolean }",
  "function Menu() { const [open, setOpen] = useState(false); return open; }",
  "function force(isForced?: boolean) {}",
  "class Lid { isOpen: boolean = false }",
  "let isDone: boolean = false;",
  "const Opened = z.object({ open: z.boolean().optional() });",
  "const Shown = Schema.Struct({ open: Schema.optionalKey(Schema.Boolean) });",
  "const pick = (value: string | null | undefined) => value;",
  "const Label = ({ label = 'x', error = null }) => label;",
  "function greet({ first = given || 'x', last = family || 'y' }) {}",
  "type If<A extends boolean, B extends boolean> = [A, B];",
  "interface Picker<Multiple extends boolean | undefined> { disabled: boolean }",
  "type Alias<Multiple extends boolean> = { disabled: boolean };",
  "type Maybe<Value> = Value | null | undefined;",
  "export type Json = string | number | boolean | null;",
  "type Present<Value> = Exclude<Value, null | undefined>;",
  "abstract class Base { abstract label: string | null | undefined; }",
  "abstract class Live { abstract accessor label: string | null | undefined; }",
  "interface Labels { [key: string]: string | null | undefined }",
  "const useUser = () => useState<User | null>(null);",
  "const useOpen = () => { const isOpen = ref(false); return isOpen; };",
  "const Join = Joi.object({ again: Joi.ref('first'), other: Joi.ref('last') });",
  "const useNone = () => { watch(ref(null), ref(null)); };",
  "class Host { constructor(o) { this.host = o.host || 'x'; this.port = o.port || 80; } }",
  "class Caller { constructor(o) { this.host = o.host || HOST; this.port = o.port || PORT; } }",
  "function connect({ host = env.HOST || HOST, port = env.PORT || PORT }) {}",
  "const handlers = { onOpen: () => { setOpen(true); }, onClose: () => { setOpen(false); } };",
  "function isEmpty(value) { if (value) { return false; } return true; }",
  "const first = (all) => { if (all) { return Option.some(all[0]); } return Option.none(); };",
  "test(() => { expect(isA(1)).toBe(true); expect(isA(2)).toBe(false); });",
  "toggle(true, false);",
  "const Opt = Type.Object({ open: Type.Optional(Type.Boolean()) });",
  'const theme = { color: "red", size: 2 };',
  "const pair = { left: one, right: two };",
  "const wide = width + 1, tall = height * 2;",
  "const left = -one, top = -two;",
  "const nick = user.nick ?? other, mail = user.mail ?? other;",
  "user?.door?.open?.();",
  "const made = { left: make(one)(two), right: make(two)(one) };",
  "door.mode = one ? true : false;",
  "class Cap { accessor isOpen: boolean = false }",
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
