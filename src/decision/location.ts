import type { Location } from "@oxlint/plugins";
import {
  Array as Arr,
  Boolean as Bool,
  Number as Num,
  Option,
  Predicate,
  String as Str,
  Record as Rec,
  pipe,
  Function as Fn,
} from "effect";

import { choiceOf, probabilityOfChoice } from "./answer.ts";
import type { Answer, ChoiceQuestion, LineRange, RequestMatch, RuleLocation } from "./types.ts";

/**
 * Argument count at which a dual location helper taking two arguments is called data-first rather
 * than curried.
 * @hime5 oxlint-plugin-decision.location.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Argument count at which a dual location helper taking three arguments is called data-first rather
 * than curried.
 * @hime5 oxlint-plugin-decision.location.data-first-arity-three
 */
const DATA_FIRST_ARITY_3 = 3;

/**
 * Most line options a location question offers the model, so long snippets are grouped into ranges
 * to stay under it.
 * @hime5 oxlint-plugin-decision.location.choice-option-limit
 */
const CHOICE_OPTION_LIMIT = 254;

/**
 * Number of the first source line, since locations are counted from one.
 * @hime5 oxlint-plugin-decision.location.first-line
 */
const FIRST_LINE = 1;

/**
 * Fewest lines grouped into one candidate range when a snippet is split into choices.
 * @hime5 oxlint-plugin-decision.location.minimum-width
 */
const MINIMUM_WIDTH = 1;

/**
 * Choice the model selects when no violation exists or its place in the snippet is unclear.
 * @hime5 oxlint-plugin-decision.location.unknown-choice
 */
const UNKNOWN_CHOICE = "unknown";

/**
 * Splits source text at every line terminator JavaScript recognizes, so line numbers match the
 * linter's.
 */
export const sourceLines = (text: string): readonly string[] =>
  Str.split(text, /\r\n|[\n\r\u2028\u2029]/u);

/**
 * A rule match whose rule asks where the violation is and whose snippet was sent whole, so a line
 * can be chosen.
 */
export type LocatedMatch = RequestMatch & {
  readonly rule: { readonly question: string; readonly location: RuleLocation };
};

/**
 * Tells whether a match can be placed on a line: its rule has a location question and its snippet
 * was not cut.
 */
export const locates = (match: RequestMatch): match is LocatedMatch =>
  Predicate.isNotUndefined(match.rule.location) && !match.truncated;

/** One line of a snippet together with its one-based position. */
export interface NumberedLine {
  readonly text: string;
  readonly line: number;
}

/**
 * Range covering a whole snippet, used when a question may point anywhere in the file.
 * @hime5 oxlint-plugin-decision.location.every-line
 */
export const EVERY_LINE: LineRange = { start: FIRST_LINE, end: Number.POSITIVE_INFINITY };

/** Tells whether a line number falls inside an inclusive range. */
const isWithin = (line: number, within: LineRange): boolean =>
  Num.between(line, { minimum: within.start, maximum: within.end });

/** Short choice key such as L3 or L3-L7 that the model answers with. */
const rangeKey = ({ start, end }: LineRange): string =>
  Bool.match(start === end, {
    onTrue: () => `L${String(start)}`,
    onFalse: () => `L${String(start)}-L${String(end)}`,
  });

/** Human-readable wording of a range shown to the model as the meaning of its choice key. */
const rangeLabel = ({ start, end }: LineRange): string =>
  Bool.match(start === end, {
    onTrue: () => `Line ${String(start)}`,
    onFalse: () => `Lines ${String(start)} to ${String(end)}`,
  });

/** Range spanning the first to the last line of a group. */
const rangeOf = (group: Arr.NonEmptyReadonlyArray<NumberedLine>): LineRange => ({
  start: Arr.headNonEmpty(group).line,
  end: Arr.lastNonEmpty(group).line,
});

/** Pairs every line of a snippet with its one-based line number. */
export const numberedLines = (snippet: string): readonly NumberedLine[] =>
  pipe(
    sourceLines(snippet),
    Arr.map((text, index) => ({ text, line: Num.sum(index, FIRST_LINE) })),
  );

/**
 * Groups the non-blank lines inside a range into at most the allowed number of choices, keyed by
 * their range.
 */
export const locationCandidates: {
  (within: LineRange): (snippet: string) => Readonly<Record<string, LineRange>>;
  (snippet: string, within: LineRange): Readonly<Record<string, LineRange>>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (snippet: string, within: LineRange): Readonly<Record<string, LineRange>> => {
    const lines = pipe(
      numberedLines(snippet),
      Arr.filter(({ text, line }) => Str.trim(text).length >= FIRST_LINE && isWithin(line, within)),
    );
    const width = Math.max(MINIMUM_WIDTH, Math.ceil(lines.length / CHOICE_OPTION_LIMIT));
    return Rec.fromEntries(
      pipe(
        Arr.chunksOf(lines, width),
        Arr.map((group) => {
          const range = rangeOf(group);
          return [rangeKey(range), range];
        }),
      ),
    );
  },
);

/**
 * Builds the choice question that asks the model which line or range of a file violates a rule,
 * with an unknown option.
 */
export const locationQuestion: {
  (
    ref: string,
    candidates: Readonly<Record<string, LineRange>>,
  ): (match: LocatedMatch) => ChoiceQuestion;
  (
    match: LocatedMatch,
    ref: string,
    candidates: Readonly<Record<string, LineRange>>,
  ): ChoiceQuestion;
} = Fn.dual(
  DATA_FIRST_ARITY_3,
  (
    match: LocatedMatch,
    ref: string,
    candidates: Readonly<Record<string, LineRange>>,
  ): ChoiceQuestion => ({
    type: "choice",
    instructions: `Consider only the numbered source in state.snippets.${ref}. If it violates this rule, select the line (or range containing that line) to annotate. Rule: ${match.rule.question} Location: ${match.rule.location.question} If multiple violations exist, select the earliest one. Select ${UNKNOWN_CHOICE} if no violation exists or its location is unclear.`,
    criteria: {
      ...Rec.fromEntries(
        pipe(
          Rec.toEntries(candidates),
          Arr.map(([key, range]) => [key, rangeLabel(range)]),
        ),
      ),
      [UNKNOWN_CHOICE]: "No clear source location for this violation",
    },
  }),
);

/** Map from each choice key of a question to the meaning shown to the model. */
export type ChoiceCriteria = ChoiceQuestion["criteria"];

/** Tells whether an answer picks one of the offered choices and carries a usable probability. */
export const validChoice: {
  (criteria: ChoiceCriteria): (answer: Answer | undefined) => boolean;
  (answer: Answer | undefined, criteria: ChoiceCriteria): boolean;
} = Fn.dual(DATA_FIRST_ARITY, (answer: Answer | undefined, criteria: ChoiceCriteria): boolean =>
  Option.exists(
    choiceOf(answer),
    (chosen) => Rec.has(criteria, chosen.choice) && Option.isSome(probabilityOfChoice(chosen)),
  ),
);

/** Range the model chose, kept only when its probability reaches the location cutoff. */
export const selectedLocation: {
  (
    candidates: Readonly<Record<string, LineRange>>,
    cutoff: number,
  ): (answer: Answer | undefined) => Option.Option<LineRange>;
  (
    answer: Answer | undefined,
    candidates: Readonly<Record<string, LineRange>>,
    cutoff: number,
  ): Option.Option<LineRange>;
} = Fn.dual(
  DATA_FIRST_ARITY_3,
  (
    answer: Answer | undefined,
    candidates: Readonly<Record<string, LineRange>>,
    cutoff: number,
  ): Option.Option<LineRange> =>
    choiceOf(answer).pipe(
      Option.filter((chosen) =>
        Option.exists(probabilityOfChoice(chosen), (probability) =>
          Num.isGreaterThanOrEqualTo(probability, cutoff),
        ),
      ),
      Option.flatMap(({ choice }) => Option.fromUndefinedOr(candidates[choice])),
    ),
);

/**
 * Report location spanning the text of one snippet line, from its first non-space character to its
 * trimmed end.
 */
export const locationOfLine: {
  (line: number): (snippet: string) => Location;
  (snippet: string, line: number): Location;
} = Fn.dual(DATA_FIRST_ARITY, (snippet: string, line: number): Location => {
  const text = Option.getOrElse(Arr.get(sourceLines(snippet), Num.decrement(line)), () => "");
  return {
    start: {
      line,
      column: Option.getOrElse(Str.search(/\S/u)(text), () => Num.decrement(FIRST_LINE)),
    },
    end: { line, column: Str.trimEnd(text).length },
  };
});
