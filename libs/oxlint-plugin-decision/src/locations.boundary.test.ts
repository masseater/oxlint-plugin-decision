import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { diagnosticsIn, outputOf } from "@r_masseater/oxlint-trial/findings";
import { lint, makeProject } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { no, yes, answering, choose, lineWith } from "@r_masseater/oxlint-trial/replies";
import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Order, Record as Rec, String as Str, Struct, pipe } from "effect";

import { FILE_RULE, FILE_RULE_SETUP, LOG_CALL, SOURCE } from "./file-rule.test.fixture.ts";

type Received = Parameters<ReturnType<typeof answering>>[0];

type LocateLine = Parameters<typeof answering>[0];

type Finding = Effect.Success<ReturnType<typeof diagnosticsIn>>[number];

/** @hime5 oxlint-plugin-decision.test.locations.file-lint */
interface FileLint {
  readonly reply: ReturnType<typeof answering>;
  readonly text?: string;
  readonly setup?: object;
}

/** @hime5 oxlint-plugin-decision.test.locations.padding-lines */
const PADDING_LINES = 600;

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

const lintFile = Effect.fn(function* lintFile({ reply, text = SOURCE, setup = {} }: FileLint) {
  const { env, requests } = yield* fakeProvider(reply);
  const cwd = yield* makeProject({
    files: { "source.ts": text },
    setup: { ...FILE_RULE_SETUP, ...setup },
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
  const [first] = yield* requests;
  assertInclude(toJson(first), String.raw`L4| \tconsole.log`);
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

const lengthBefore = (text: string): number => {
  const [before] = Str.split(SOURCE, text);
  return before.length;
};

/** @hime5 oxlint-plugin-decision.test.locations.cut-snippets */
const CUT_SNIPPETS = [
  lengthBefore("g(user.email"),
  lengthBefore("\tconsole"),
  Str.trimEnd(SOURCE).length,
];

/** @hime5 oxlint-plugin-decision.test.locations.truncation */
interface Truncation {
  readonly ci: string;
  readonly maxSnippetChars: number;
}

/** @hime5 oxlint-plugin-decision.test.locations.truncations */
const truncations: readonly Truncation[] = pipe(
  ["fail", "skip"],
  Arr.flatMap((ci) =>
    pipe(
      CUT_SNIPPETS,
      Arr.map((maxSnippetChars) => ({ ci, maxSnippetChars })),
    ),
  ),
);

const neverLocatesTruncated = Effect.fn(function* test(setup: Truncation) {
  const { run, findings, requests } = yield* lintFile({
    setup,
    reply: answersBoth(yes(), callLine),
  });
  strictEqual(run.exit, "failed", outputOf(run));
  deepStrictEqual(pipe(findings, Arr.map(placeOf)), FILE_LEVEL);
  const ids = yield* idsIn(requests);
  deepStrictEqual(ids, ONLY_THE_RULE);
});

const locatesUncut = Effect.fn(function* test() {
  const { findings } = yield* lintFile({
    setup: { maxSnippetChars: SOURCE.length },
    reply: answersBoth(yes(), callLine),
  });
  deepStrictEqual(pipe(findings, Arr.map(placeOf)), [CALL_PLACE]);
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

const asksEachModel = Effect.fn(function* test() {
  const { findings, requests } = yield* lintFile({
    setup: { model: TWO_MODELS },
    reply: answersBoth(yes(), callLine),
  });
  const received = yield* requests;
  const models = pipe(
    received,
    Arr.map(({ model }) => model),
    (all) => Arr.sort(all, Order.String),
  );
  deepStrictEqual(
    { places: pipe(findings, Arr.map(placeOf)), models },
    {
      places: [CALL_PLACE, CALL_PLACE],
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

layer(nodeServices, { excludeTestServices: true })("locating a file rule's violation", (it) => {
  it.effect.each(["\n", "\r\n", "\r"])("reports the source line across %j", lineAndColumn);

  it.effect.each(["\u2028", "\u2029"])("reports the source span across %j", (newline) =>
    spanAcross(newline),
  );

  it.effect("keeps the file-level report without a location question", withoutLocation);

  it.effect.each(truncations)("never locates a truncated snippet (%o)", neverLocatesTruncated);

  it.effect("locates a snippet that is as long as the limit", locatesUncut);

  it.effect.each(UNCERTAIN)(
    "caches an uncertain answer and reports at file level (%s)",
    (uncertain) => cachesUncertain(uncertain),
  );

  it.effect("asks for no line when the rule is not broken", noViolation);
});

layer(nodeServices, { excludeTestServices: true })("a location question", (it) => {
  it.effect.each(MISFITS)("reports at file level for $name", refusesTheMisfit);

  it.effect("offers each line that holds text", offersLines);

  it.effect.each(LONG_FILES)("offers $offered choices for $lines lines", offersRanges);

  it.effect("asks each model for the line of its own answer", asksEachModel);
});
