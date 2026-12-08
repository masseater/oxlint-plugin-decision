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

/** @hime5 oxlint-plugin-decision.test.locations.first-line Line a file rule's violation falls back to when it cannot be located. */
const FIRST_LINE = 1;

/** @hime5 oxlint-plugin-decision.test.locations.call-line Source line of the logging call the violation should point at. */
const CALL_LINE = 4;

/** @hime5 oxlint-plugin-decision.test.locations.call-column Source column of the logging call the violation should point at. */
const CALL_COLUMN = 2;

/** @hime5 oxlint-plugin-decision.test.locations.truncate-after-call Characters past the start of the call kept in a snippet that still includes it. */
const TRUNCATE_AFTER_CALL = 10;

/** @hime5 oxlint-plugin-decision.test.locations.one Count of judge requests and diagnostics expected in a run. */
const ONE = 1;

/** @hime5 oxlint-plugin-decision.test.locations.start Offset of the start of the source text. */
const START = 0;

/** @hime5 oxlint-plugin-decision.test.locations.line-separator-code Code point of the Unicode line separator, which JavaScript treats as a line break. */
const LINE_SEPARATOR_CODE = 0x20_28;

/** @hime5 oxlint-plugin-decision.test.locations.paragraph-separator-code Code point of the Unicode paragraph separator, which JavaScript treats as a line break. */
const PARAGRAPH_SEPARATOR_CODE = 0x20_29;

/** @hime5 oxlint-plugin-decision.test.locations.line-separator Unicode line separator used as a newline to check the reported span stays correct. */
const LINE_SEPARATOR = String.fromCodePoint(LINE_SEPARATOR_CODE);

/** @hime5 oxlint-plugin-decision.test.locations.paragraph-separator Unicode paragraph separator used as a newline to check the reported span stays correct. */
const PARAGRAPH_SEPARATOR = String.fromCodePoint(PARAGRAPH_SEPARATOR_CODE);

interface Truncation {
  readonly ci: CiBehavior;
  readonly maxSnippetChars: number;
}

const byteOffset = (text: string): number => {
  const end = Option.getOrElse(Str.indexOf("console")(text), () => START);
  return new TextEncoder().encode(Str.slice(START, end)(text)).length;
};

/** @hime5 oxlint-plugin-decision.test.locations.first-snippet Source snippet sent in the first judge request, to check what the judge saw. */
const firstSnippet = loggedRequests.pipe(
  Effect.map((requests) =>
    Arr.head(requests).pipe(
      Option.flatMap(({ body }) => Option.fromUndefinedOr(body.state.snippets["s0"])),
    ),
  ),
);

/** @hime5 oxlint-plugin-decision.test.locations.question-ids Question ids asked in the first judge request, to check which snippets were judged. */
const questionIds = loggedRequests.pipe(
  Effect.map((requests) =>
    Arr.head(requests).pipe(Option.map(({ body }) => Rec.keys(body.questions))),
  ),
);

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

const lineAndColumn = (newline: string): MockTest =>
  Effect.gen(function* test() {
    const diagnostics = yield* spanAcross(newline);
    deepStrictEqual(
      spanOf(diagnostics).pipe(Option.map(({ line, column }) => ({ line, column }))),
      Option.some({ line: CALL_LINE, column: CALL_COLUMN }),
    );
  });

/** @hime5 oxlint-plugin-decision.test.locations.without-location Checks that a file rule without a location question reports the first line and sends the whole source. */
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

/** @hime5 oxlint-plugin-decision.test.locations.truncations Snippet limits in both CI behaviors that cut the source before or inside the call. */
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

/** @hime5 oxlint-plugin-decision.test.locations.no-violation Checks that a large source the judge finds clean passes with no diagnostics. */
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
