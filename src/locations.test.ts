import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import type { CiBehavior } from "#/decision/index.ts";

import { FAILED, PASSED, TIMEOUT, withMock } from "./fixtures.test.support.ts";
import type { MockTest } from "./fixtures.test.support.ts";
import {
  LARGE_SOURCE,
  LOG_CALL,
  SOURCE,
  fileRule,
  lineOf,
  locationProject,
  spanOf,
} from "./location-fixture.test.support.ts";
import { loggedRequests } from "./mock-typesafe.test.support.ts";
import type { OxlintDiagnostic } from "./oxlint.test.support.ts";

/**
 * Line a file rule's violation falls back to when it cannot be located.
 * @hime5 oxlint-plugin-decision.test.locations.first-line
 */
const FIRST_LINE = 1;

/**
 * Source line of the logging call the violation should point at.
 * @hime5 oxlint-plugin-decision.test.locations.call-line
 */
const CALL_LINE = 4;

/**
 * Source column of the logging call the violation should point at.
 * @hime5 oxlint-plugin-decision.test.locations.call-column
 */
const CALL_COLUMN = 2;

/**
 * Characters past the start of the call kept in a snippet that still includes it.
 * @hime5 oxlint-plugin-decision.test.locations.truncate-after-call
 */
const TRUNCATE_AFTER_CALL = 10;

/**
 * Count of judge requests and diagnostics expected in a run.
 * @hime5 oxlint-plugin-decision.test.locations.one
 */
const ONE = 1;

/**
 * Offset of the start of the source text.
 * @hime5 oxlint-plugin-decision.test.locations.start
 */
const START = 0;

/**
 * Code point of the Unicode line separator, which JavaScript treats as a line break.
 * @hime5 oxlint-plugin-decision.test.locations.line-separator-code
 */
const LINE_SEPARATOR_CODE = 0x20_28;

/**
 * Code point of the Unicode paragraph separator, which JavaScript treats as a line break.
 * @hime5 oxlint-plugin-decision.test.locations.paragraph-separator-code
 */
const PARAGRAPH_SEPARATOR_CODE = 0x20_29;

/**
 * Unicode line separator used as a newline to check the reported span stays correct.
 * @hime5 oxlint-plugin-decision.test.locations.line-separator
 */
const LINE_SEPARATOR = String.fromCodePoint(LINE_SEPARATOR_CODE);

/**
 * Unicode paragraph separator used as a newline to check the reported span stays correct.
 * @hime5 oxlint-plugin-decision.test.locations.paragraph-separator
 */
const PARAGRAPH_SEPARATOR = String.fromCodePoint(PARAGRAPH_SEPARATOR_CODE);

/** Snippet length and CI behavior of one case where the source sent to the judge is cut short. */
interface Truncation {
  readonly ci: CiBehavior;
  readonly maxSnippetChars: number;
}

/** UTF-8 byte position of the logging call in a source, the offset oxlint expects in a span. */
const byteOffset = (text: string): number => {
  const end = Option.getOrElse(Str.indexOf("console")(text), () => START);
  return new TextEncoder().encode(Str.slice(START, end)(text)).length;
};

/**
 * Source snippet sent in the first judge request, to check what the judge saw.
 * @hime5 oxlint-plugin-decision.test.locations.first-snippet
 */
const firstSnippet = loggedRequests.pipe(
  Effect.map((requests) =>
    Arr.head(requests).pipe(
      Option.flatMap(({ body }) => Option.fromUndefinedOr(body.state.snippets["s0"])),
    ),
  ),
);

/**
 * Question ids asked in the first judge request, to check which snippets were judged.
 * @hime5 oxlint-plugin-decision.test.locations.question-ids
 */
const questionIds = loggedRequests.pipe(
  Effect.map((requests) =>
    Arr.head(requests).pipe(Option.map(({ body }) => Rec.keys(body.questions))),
  ),
);

/**
 * Lints a source whose lines end with the given newline and returns diagnostics after checking the
 * span offset.
 */
const spanAcross = (newline: string): MockTest<readonly OxlintDiagnostic[]> =>
  Effect.scoped(
    Effect.gen(function* test() {
      const text = Str.replaceAll("\n", newline)(SOURCE);
      const { run, diagnostics } = yield* (yield* locationProject({ text })).lint;
      strictEqual(run.status, FAILED, `${run.stdout}${run.stderr}`);
      const span = spanOf(diagnostics).pipe(
        Option.map(({ offset, length }) => ({ offset, length })),
      );
      deepStrictEqual(span, Option.some({ offset: byteOffset(text), length: LOG_CALL.length }));
      strictEqual((yield* loggedRequests).length, ONE);
      const snippet = yield* firstSnippet;
      assertInclude(
        Option.getOrElse(snippet, () => ""),
        "L4| \tconsole.log",
      );
      return diagnostics;
    }),
  );

/**
 * Checks that the violation is reported at the logging call's line and column with the given
 * newline.
 */
const lineAndColumn = (newline: string): MockTest =>
  Effect.gen(function* test() {
    const diagnostics = yield* spanAcross(newline);
    deepStrictEqual(
      spanOf(diagnostics).pipe(Option.map(({ line, column }) => ({ line, column }))),
      Option.some({ line: CALL_LINE, column: CALL_COLUMN }),
    );
  });

/**
 * Checks that a file rule without a location question reports the first line and sends the whole
 * source.
 * @hime5 oxlint-plugin-decision.test.locations.without-location
 */
const withoutLocation = Effect.scoped(
  Effect.gen(function* test() {
    const { location: _location, ...rule } = fileRule;
    const { diagnostics } = yield* (yield* locationProject({ options: { rules: [rule] } })).lint;
    deepStrictEqual(lineOf(diagnostics), Option.some(FIRST_LINE));
    const snippet = yield* firstSnippet;
    deepStrictEqual(snippet, Option.some(SOURCE));
    const ids = yield* questionIds;
    deepStrictEqual(ids, Option.some(["s0"]));
  }),
);

/**
 * Snippet limits in both CI behaviors that cut the source before or inside the call.
 * @hime5 oxlint-plugin-decision.test.locations.truncations
 */
const truncations: readonly Truncation[] = pipe(
  ["fail", "skip"] as const,
  Arr.flatMap((ci) =>
    pipe(
      [
        Option.getOrElse(Str.indexOf("console")(SOURCE), () => START) + TRUNCATE_AFTER_CALL,
        Option.getOrElse(Str.indexOf("\tconsole")(SOURCE), () => START),
        SOURCE.length - ONE,
      ],
      Arr.map((maxSnippetChars) => ({ ci, maxSnippetChars })),
    ),
  ),
);

/** Checks that a cut-short source is reported at the first line instead of a guessed location. */
const neverLocatesTruncated = ({ ci, maxSnippetChars }: Truncation): MockTest =>
  Effect.scoped(
    Effect.gen(function* test() {
      const project = yield* locationProject({
        options: { ci, maxSnippetChars },
        token: "location-always-positive",
      });
      const { run, diagnostics } = yield* project.lint;
      strictEqual(run.status, FAILED, `${run.stdout}${run.stderr}`);
      deepStrictEqual(diagnostics.length, ONE);
      deepStrictEqual(lineOf(diagnostics), Option.some(FIRST_LINE));
      const ids = yield* questionIds;
      deepStrictEqual(ids, Option.some(["s0"]));
    }),
  );

/** Checks that an uncertain verdict is cached so a second lint sends no new request. */
const cachesUncertain = (token: string): MockTest =>
  Effect.scoped(
    Effect.gen(function* test() {
      const project = yield* locationProject({ token });
      const first = yield* project.lint;
      deepStrictEqual(lineOf(first.diagnostics), Option.some(FIRST_LINE));
      deepStrictEqual((yield* project.lint).diagnostics, first.diagnostics);
      strictEqual((yield* loggedRequests).length, ONE);
    }),
  );

/**
 * Checks that a large source the judge finds clean passes with no diagnostics.
 * @hime5 oxlint-plugin-decision.test.locations.no-violation
 */
const noViolation = Effect.scoped(
  Effect.gen(function* test() {
    const project = yield* locationProject({ text: LARGE_SOURCE, token: "location-no-violation" });
    const { run, diagnostics } = yield* project.lint;
    strictEqual(run.status, PASSED, `${run.stdout}${run.stderr}`);
    deepStrictEqual(diagnostics, []);
    strictEqual((yield* loggedRequests).length, ONE);
  }),
);

layer(nodeServices, { excludeTestServices: true })("locating a file rule's violation", (it) => {
  it.effect.each(["\n", "\r\n", "\r"])(
    "reports the source line across %j",
    (newline) => withMock(lineAndColumn(newline)),
    TIMEOUT,
  );

  it.effect.each([LINE_SEPARATOR, PARAGRAPH_SEPARATOR])(
    "reports the source span across %j",
    (newline) => spanAcross(newline).pipe(Effect.asVoid, withMock),
    TIMEOUT,
  );

  it.effect(
    "keeps the file-level report without a location question",
    () => withMock(withoutLocation),
    TIMEOUT,
  );

  it.effect.each(truncations)(
    "never locates a truncated snippet (%o)",
    (truncation) => withMock(neverLocatesTruncated(truncation)),
    TIMEOUT,
  );

  it.effect.each(["location-uncertain", "location-unknown"])(
    "caches an uncertain answer and reports at file level (%s)",
    (token) => withMock(cachesUncertain(token)),
    TIMEOUT,
  );

  it.effect(
    "does not let a confident location create a violation",
    () => withMock(noViolation),
    TIMEOUT,
  );
});
