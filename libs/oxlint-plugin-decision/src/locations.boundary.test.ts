import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { diagnosticsIn, outputOf } from "@r_masseater/oxlint-trial/findings";
import { lint, makeProject } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { no, yes, answering, choose, lineWith } from "@r_masseater/oxlint-trial/replies";
import { toJson } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Effect,
  Match,
  Order,
  Record as Rec,
  String as Str,
  Struct,
  pipe,
} from "effect";

import { FILE_RULE, FILE_RULE_SETUP, LOG_CALL, SOURCE } from "./file-rule.test.fixture.ts";

type Received = Parameters<ReturnType<typeof answering>>[0];

type LocateLine = Parameters<typeof answering>[0];

type Finding = Effect.Success<ReturnType<typeof diagnosticsIn>>[number];

/** @hime5 oxlint-plugin-decision.test.locations.file-lint */
interface FileLint {
  readonly reply: ReturnType<typeof answering>;
  readonly text?: string;
  readonly setup?: object;
  readonly rules?: Readonly<Record<string, string>>;
}

/** @hime5 oxlint-plugin-decision.test.locations.small-rule */
const SMALL_RULE = Struct.omit(FILE_RULE, ["target", "letTheModelReadTheWholeFile"]);

/** @hime5 oxlint-plugin-decision.test.locations.padding-lines */
const PADDING_LINES = 600;

/** @hime5 oxlint-plugin-decision.test.locations.many-lines */
const MANY_LINES = 8000;

/** @hime5 oxlint-plugin-decision.test.locations.only-the-rule */
const ONLY_THE_RULE = [["s0"]];

/** @hime5 oxlint-plugin-decision.test.locations.rule-then-line */
const RULE_THEN_LINE = [["s0"], ["s0_location"]];

const answersBoth = (rule: unknown, locate: LocateLine): ReturnType<typeof answering> =>
  answering((asked) => {
    if (asked.type === "choice") {
      return locate(asked);
    }
    return rule;
  });

const callLine: LocateLine = (asked) =>
  choose({ choice: lineWith(asked, LOG_CALL), probability: 0.99 });

const lintFile = Effect.fn(function* lintFile({
  reply,
  text = SOURCE,
  setup = {},
  ...use
}: FileLint) {
  const { env, requests } = yield* fakeProvider(reply);
  const cwd = yield* makeProject({
    files: { "source.ts": text },
    setup: { ...FILE_RULE_SETUP, ...setup },
    ...use,
  });
  const lintAgain = lint(cwd, { env: { ...env, CI: "1" }, format: "json" });
  const run = yield* lintAgain;
  const findings = yield* diagnosticsIn(run);
  return { run, findings, requests, lintAgain };
});

const idsIn = Effect.map(
  Arr.map(({ asked }: Received) =>
    pipe(
      asked,
      Arr.map(({ id }) => id),
    ),
  ),
);

const bytesBefore = (text: string): number => {
  const [before] = Str.split(text, "console");
  return new TextEncoder().encode(before).length;
};

const numbersOnlyTheSecond = Effect.fnUntraced(function* numbersOnlyTheSecond(
  requests: Effect.Success<ReturnType<typeof lintFile>>["requests"],
) {
  const [first, second] = yield* requests;
  assertFalse(Str.includes("L4|")(toJson(first)));
  assertInclude(toJson(second), String.raw`L4| \tconsole.log`);
});

const spanAcross = Effect.fn(function* spanAcross(newline: string) {
  const text = Str.replaceAll("\n", newline)(SOURCE);
  const { run, findings, requests } = yield* lintFile({
    text,
    reply: answersBoth(yes(), callLine),
  });
  strictEqual(run.exit, "failed", outputOf(run));
  const spans = pipe(
    findings,
    Arr.map(({ span }) => [span.offset, span.length]),
  );
  deepStrictEqual(spans, [[bytesBefore(text), LOG_CALL.length]]);
  const ids = yield* idsIn(requests);
  deepStrictEqual(ids, RULE_THEN_LINE);
  yield* numbersOnlyTheSecond(requests);
  return findings;
});

const placeOf = ({ span }: Finding): unknown => ({ line: span.line, column: span.column });

/** @hime5 oxlint-plugin-decision.test.locations.call-place */
const CALL_PLACE = { line: 4, column: 2 };

const lineAndColumn = Effect.fn(function* test(newline: string) {
  const findings = yield* spanAcross(newline);
  deepStrictEqual(pipe(findings, Arr.map(placeOf)), [CALL_PLACE]);
});

/** @hime5 oxlint-plugin-decision.test.locations.file-level */
const FILE_LEVEL = [{ line: 1, column: 1 }];

const withoutLocation = Effect.fn(function* test() {
  const { findings, requests } = yield* lintFile({
    setup: { rules: [Struct.omit(FILE_RULE, ["location"])] },
    reply: answersBoth(yes(), callLine),
  });
  deepStrictEqual(pipe(findings, Arr.map(placeOf)), FILE_LEVEL);
  const received = yield* requests;
  deepStrictEqual(
    pipe(
      received,
      Arr.map(({ state, asked }) => ({
        state,
        ids: pipe(
          asked,
          Arr.map(({ id }) => id),
        ),
      })),
    ),
    [{ state: { snippets: { s0: SOURCE } }, ids: ["s0"] }],
  );
});

/** @hime5 oxlint-plugin-decision.test.locations.inner-places */
const INNER_PLACES = [
  {
    name: "a function in a file",
    rule: { target: "function" },
    text: `ok();\n  function save() { ok();\n ${LOG_CALL} }\n`,
    place: { line: 3, column: 2 },
  },
  {
    name: "the first line of a function",
    rule: { target: "function" },
    text: `ok();\n  function save() { ${LOG_CALL}\n }\n`,
    place: { line: 2, column: 3 },
  },
  {
    name: "a statement of a file",
    rule: {},
    text: `import "ok";\n\nif (ok) {\n\t${LOG_CALL}\n}\n`,
    place: { line: 4, column: 2 },
  },
  {
    name: "a function and the comment above it",
    rule: { target: "function", context: { scope: "comment" } },
    text: `ok();\n// Saves.\nfunction save() {\n  ${LOG_CALL}\n}\n`,
    place: { line: 4, column: 3 },
  },
] as const;

const insideTheMatch = Effect.fn(function* test({
  rule,
  text,
  place,
}: (typeof INNER_PLACES)[number]) {
  const { findings } = yield* lintFile({
    text,
    setup: { rules: [{ ...SMALL_RULE, ...rule }] },
    reply: answersBoth(yes(), callLine),
  });
  deepStrictEqual(pipe(findings, Arr.map(placeOf)), [place]);
});

/** @hime5 oxlint-plugin-decision.test.locations.only-lines */
const ONLY_LINES = [
  {
    name: "the only line of a statement",
    rule: SMALL_RULE,
    text: `import "ok";\n  ${LOG_CALL}\n`,
    place: { line: 2, column: 3 },
  },
  {
    name: "the only line of a file that holds text",
    rule: FILE_RULE,
    text: `\n\n\t${LOG_CALL}\n`,
    place: { line: 3, column: 2 },
  },
] as const;

const needsNoQuestion = Effect.fn(function* test({
  rule,
  text,
  place,
}: (typeof ONLY_LINES)[number]) {
  const { findings, requests } = yield* lintFile({
    text,
    setup: { rules: [rule] },
    reply: answersBoth(yes(), () => ({ type: "refusal" })),
  });
  deepStrictEqual(pipe(findings, Arr.map(placeOf)), [place]);
  const ids = yield* idsIn(requests);
  deepStrictEqual(ids, ONLY_THE_RULE);
});

/** @hime5 oxlint-plugin-decision.test.locations.uncertain */
const UNCERTAIN: readonly (readonly [string, LocateLine])[] = [
  [
    "location-uncertain",
    (asked): unknown => choose({ choice: lineWith(asked, LOG_CALL), probability: 0.6 }),
  ],
  ["location-unknown", (): unknown => choose({ choice: "unknown", probability: 0.99 })],
];

const cachesUncertain = Effect.fn(function* test([, locate]: (typeof UNCERTAIN)[number]) {
  const reply = answersBoth(yes(), locate);
  const { findings, requests, lintAgain } = yield* lintFile({ reply });
  deepStrictEqual(pipe(findings, Arr.map(placeOf)), FILE_LEVEL);
  const again = yield* lintAgain.pipe(Effect.flatMap(diagnosticsIn));
  deepStrictEqual(again, findings);
  const ids = yield* idsIn(requests);
  deepStrictEqual(ids, RULE_THEN_LINE);
});

/** @hime5 oxlint-plugin-decision.test.locations.not-located */
const NOT_LOCATED: typeof UNCERTAIN = [
  ...UNCERTAIN,
  ["location-refused", (): unknown => ({ type: "refusal" })],
];

const staysAtTheMatch = Effect.fn(function* test([, locate]: (typeof NOT_LOCATED)[number]) {
  const { findings } = yield* lintFile({
    text: `ok();\n// Saves.\nfunction save() {\n  ${LOG_CALL}\n}\n`,
    setup: { rules: [{ ...SMALL_RULE, target: "function", context: { scope: "comment" } }] },
    reply: answersBoth(yes(), locate),
  });
  deepStrictEqual(pipe(findings, Arr.map(placeOf), Arr.dedupe), [{ line: 3, column: 1 }]);
});

/** @hime5 oxlint-plugin-decision.test.locations.misfits */
const MISFITS = [
  { name: "a line it was not offered", answer: { choice: "L9", probabilities: { L9: 0.99 } } },
  { name: "a line without its probability", answer: { choice: "L4", probabilities: {} } },
] as const;

const refusesTheMisfit = Effect.fn(function* test({ answer }: (typeof MISFITS)[number]) {
  const { findings } = yield* lintFile({
    reply: answersBoth(yes(), () => ({ type: "choice", ...answer })),
  });
  deepStrictEqual(
    pipe(
      findings,
      Arr.map(({ message, span }) => ({
        line: span.line,
        misfit: Str.includes("gave no valid answer while locating [no-personal-data]")(message),
      })),
    ),
    [
      { line: 1, misfit: false },
      { line: 1, misfit: true },
    ],
  );
});

/** @hime5 oxlint-plugin-decision.test.locations.unnumbered */
const UNNUMBERED = `const list = [\n${Str.repeat(MANY_LINES)("one.two(),\n")}];\n`;

const tooLongToNumber = Effect.fn(function* test() {
  const { run, findings, requests } = yield* lintFile({
    text: UNNUMBERED,
    rules: { [`decision/${FILE_RULE.id}`]: "warn" },
    reply: answering(yes),
  });
  deepStrictEqual(
    { exit: run.exit, places: pipe(findings, Arr.map(placeOf)), stderr: run.stderr },
    {
      exit: "passed",
      places: FILE_LEVEL,
      stderr:
        "oxlint-plugin-decision: the decision model did not answer where a violation is, so it is reported where the code starts: typesafe/jev-latest: cannot read this much code at once (first in source.ts)\n",
    },
    outputOf(run),
  );
  const ids = yield* idsIn(requests);
  deepStrictEqual(ids, ONLY_THE_RULE);
});

/** @hime5 oxlint-plugin-decision.test.locations.unknown */
const UNKNOWN = { unknown: "No clear source location for this violation" };

const choicesFor = Effect.fn(function* choicesFor(text: string) {
  const { requests } = yield* lintFile({ text, reply: answersBoth(yes(), callLine) });
  const received = yield* requests;
  return pipe(
    received,
    Arr.flatMap(({ asked }) => asked),
    Arr.filter(({ type }) => type === "choice"),
    Arr.map(({ choices }) => choices),
  );
});

const offersLines = Effect.fn(function* test() {
  const choices = yield* choicesFor(SOURCE);
  const lines = { L1: "Line 1", L2: "Line 2", L4: "Line 4", L5: "Line 5" };
  deepStrictEqual(choices, [{ ...lines, ...UNKNOWN }]);
});

const pointsAtTheContext = Effect.fn(function* test() {
  const { requests } = yield* lintFile({
    text: `if (ok) {\n${LOG_CALL}\n}\n`,
    setup: { rules: [{ ...SMALL_RULE, context: { scope: "lines" } }] },
    reply: answersBoth(yes(), callLine),
  });
  const received = yield* requests;
  deepStrictEqual(
    pipe(
      received,
      Arr.flatMap(({ asked }) => asked),
      Arr.map(({ instructions }) =>
        Str.includes(
          "state.snippets.s0. state.contexts.c0 shows the source around it; use it only to understand the snippet. If it violates",
        )(instructions),
      ),
    ),
    [false, true],
  );
});

/** @hime5 oxlint-plugin-decision.test.locations.long-file */
interface LongFile {
  readonly lines: number;
  readonly offered: number;
  readonly some: Readonly<Record<string, string>>;
}

/** @hime5 oxlint-plugin-decision.test.locations.long-files */
const LONG_FILES: readonly LongFile[] = [
  { lines: 254, offered: 255, some: { L1: "Line 1", L254: "Line 254" } },
  { lines: 255, offered: 129, some: { "L1-L2": "Lines 1 to 2", L255: "Line 255" } },
];

const offersRanges = Effect.fn(function* test({ lines, offered, some }: LongFile) {
  const asked = yield* choicesFor(Str.repeat(lines)("1;\n"));
  const seen = pipe(
    asked,
    Arr.map((choices) => ({
      offered: Rec.size(choices),
      some: pipe(
        choices,
        Rec.filter((_label, key) => Rec.has(some, key)),
      ),
    })),
  );
  deepStrictEqual(seen, [{ offered, some }]);
});

/** @hime5 oxlint-plugin-decision.test.locations.two-models */
const TWO_MODELS = ["typesafe/jev-latest", "openrouter/acme/decider"];

const lineFor = (model: string): string =>
  Match.value(model).pipe(
    Match.when("jev-latest", () => LOG_CALL),
    Match.orElse(() => "export function"),
  );

const placeByModel = ({ message, span }: Finding): unknown => ({
  model: pipe(
    TWO_MODELS,
    Arr.filter((model) => Str.includes(model)(message)),
  ),
  line: span.line,
  column: span.column,
});

const asksEachModel = Effect.fn(function* test() {
  const { findings, requests } = yield* lintFile({
    setup: { model: TWO_MODELS },
    reply: (received) =>
      answersBoth(yes(), (asked) =>
        choose({ choice: lineWith(asked, lineFor(received.model)), probability: 0.99 }),
      )(received),
  });
  const received = yield* requests;
  const models = pipe(
    received,
    Arr.map(({ model }) => model),
    (all) => Arr.sort(all, Order.String),
  );
  deepStrictEqual(
    { places: pipe(findings, Arr.map(placeByModel)), models },
    {
      places: [
        { model: ["typesafe/jev-latest"], ...CALL_PLACE },
        { model: ["openrouter/acme/decider"], line: 2, column: 1 },
      ],
      models: ["acme/decider", "acme/decider", "jev-latest", "jev-latest"],
    },
  );
});

const noViolation = Effect.fn(function* test() {
  const { run, findings, requests } = yield* lintFile({
    text: `${Str.repeat(PADDING_LINES)("// Context\n")}${SOURCE}`,
    reply: answersBoth(no(), callLine),
  });
  strictEqual(run.exit, "passed", outputOf(run));
  deepStrictEqual(findings, []);
  const ids = yield* idsIn(requests);
  deepStrictEqual(ids, ONLY_THE_RULE);
});

layer(nodeServices, { excludeTestServices: true })("locating a violation", (it) => {
  it.effect.each(["\n", "\r\n", "\r"])("reports the source line across %j", lineAndColumn);

  it.effect.each(["\u2028", "\u2029"])("reports the source span across %j", (newline) =>
    spanAcross(newline),
  );

  it.effect("keeps the file-level report without a location question", withoutLocation);

  it.effect.each(INNER_PLACES)("reports the line inside $name", insideTheMatch);

  it.effect.each(UNCERTAIN)(
    "caches an uncertain answer and reports at file level (%s)",
    (uncertain) => cachesUncertain(uncertain),
  );

  it.effect.each(NOT_LOCATED)(
    "reports at the function and not at the comment above it (%s)",
    (notLocated) => staysAtTheMatch(notLocated),
  );

  it.effect("asks for no line when the rule is not broken", noViolation);
});

layer(nodeServices, { excludeTestServices: true })("a location question", (it) => {
  it.effect.each(MISFITS)("reports at file level for $name", refusesTheMisfit);

  it.effect("that is too long costs only the line of the violation", tooLongToNumber);

  it.effect.each(ONLY_LINES)("is not asked for $name", needsNoQuestion);

  it.effect("offers each line that holds text", offersLines);

  it.effect("says what the source around the match is for", pointsAtTheContext);

  it.effect.each(LONG_FILES)("offers $offered choices for $lines lines", offersRanges);

  it.effect("asks each model for the line of its own answer", asksEachModel);
});
