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

/** @hime5 oxlint-plugin-decision.location.data-first-arity Argument count at which a dual location helper taking two arguments is called data-first rather than curried. */
const DATA_FIRST_ARITY = 2;

/** @hime5 oxlint-plugin-decision.location.data-first-arity-three Argument count at which a dual location helper taking three arguments is called data-first rather than curried. */
const DATA_FIRST_ARITY_3 = 3;

/** @hime5 oxlint-plugin-decision.location.choice-option-limit Most line options a location question offers the model, so long snippets are grouped into ranges to stay under it. */
const CHOICE_OPTION_LIMIT = 254;

/** @hime5 oxlint-plugin-decision.location.first-line Number of the first source line, since locations are counted from one. */
const FIRST_LINE = 1;

/** @hime5 oxlint-plugin-decision.location.minimum-width Fewest lines grouped into one candidate range when a snippet is split into choices. */
const MINIMUM_WIDTH = 1;

/** @hime5 oxlint-plugin-decision.location.unknown-choice Choice the model selects when no violation exists or its place in the snippet is unclear. */
const UNKNOWN_CHOICE = "unknown";

export const sourceLines = (text: string): readonly string[] =>
  Str.split(text, /\r\n|[\n\r\u2028\u2029]/u);

export type LocatedMatch = RequestMatch & {
  readonly rule: { readonly question: string; readonly location: RuleLocation };
};

export const locates = (match: RequestMatch): match is LocatedMatch =>
  Predicate.isNotUndefined(match.rule.location) && !match.truncated;

export interface NumberedLine {
  readonly text: string;
  readonly line: number;
}

/** @hime5 oxlint-plugin-decision.location.every-line Range covering a whole snippet, used when a question may point anywhere in the file. */
export const EVERY_LINE: LineRange = { start: FIRST_LINE, end: Number.POSITIVE_INFINITY };

const isWithin = (line: number, within: LineRange): boolean =>
  Num.between(line, { minimum: within.start, maximum: within.end });

const rangeKey = ({ start, end }: LineRange): string =>
  Bool.match(start === end, {
    onTrue: () => `L${String(start)}`,
    onFalse: () => `L${String(start)}-L${String(end)}`,
  });

const rangeLabel = ({ start, end }: LineRange): string =>
  Bool.match(start === end, {
    onTrue: () => `Line ${String(start)}`,
    onFalse: () => `Lines ${String(start)} to ${String(end)}`,
  });

const rangeOf = (group: Arr.NonEmptyReadonlyArray<NumberedLine>): LineRange => ({
  start: Arr.headNonEmpty(group).line,
  end: Arr.lastNonEmpty(group).line,
});

export const numberedLines = (snippet: string): readonly NumberedLine[] =>
  pipe(
    sourceLines(snippet),
    Arr.map((text, index) => ({ text, line: Num.sum(index, FIRST_LINE) })),
  );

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

export type ChoiceCriteria = ChoiceQuestion["criteria"];

export const validChoice: {
  (criteria: ChoiceCriteria): (answer: Answer | undefined) => boolean;
  (answer: Answer | undefined, criteria: ChoiceCriteria): boolean;
} = Fn.dual(DATA_FIRST_ARITY, (answer: Answer | undefined, criteria: ChoiceCriteria): boolean =>
  Option.exists(
    choiceOf(answer),
    (chosen) => Rec.has(criteria, chosen.choice) && Option.isSome(probabilityOfChoice(chosen)),
  ),
);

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
