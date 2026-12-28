import type { Option } from "effect";
import { Array as Arr, Boolean as Bool, Predicate, Record as Rec, pipe } from "effect";

/** @hime5 oxlint-plugin-decision.question.unknown-choice */
const UNKNOWN_CHOICE = "unknown";

/** @hime5 oxlint-plugin-decision.question.line-range */
interface LineRange {
  readonly start: number;
  readonly end: number;
}

/** @hime5 oxlint-plugin-decision.question.asked-verdict */
interface AskedVerdict {
  readonly kind: "verdict";
  readonly question: string;
}

/** @hime5 oxlint-plugin-decision.question.asked-line */
interface AskedLine {
  readonly kind: "line";
  readonly question: string;
  readonly locationQuestion: string;
  readonly ranges: readonly LineRange[];
}

/** @hime5 oxlint-plugin-decision.question.ask */
export interface Ask {
  readonly snippet: string;
  readonly context?: string;
  readonly about: AskedVerdict | AskedLine;
}

/** @hime5 oxlint-plugin-decision.question.noul-question */
interface NoulQuestion {
  readonly type: "noul";
  readonly instructions: string;
}

/** @hime5 oxlint-plugin-decision.question.choice-question */
interface ChoiceQuestion {
  readonly type: "choice";
  readonly instructions: string;
  readonly criteria: Readonly<Record<string, string | null>>;
}

/** @hime5 oxlint-plugin-decision.question.refs */
interface Refs {
  readonly snippet: string;
  readonly context: string;
}

/** @hime5 oxlint-plugin-decision.question.alone */
const ALONE: Refs = { snippet: "s0", context: "c0" };

/** @hime5 oxlint-plugin-decision.question.id-suffixes */
const ID_SUFFIXES = { verdict: "", line: "_location" } as const satisfies Readonly<
  Record<Ask["about"]["kind"], string>
>;

export const questionIdAt = ({ about }: Ask, ref = ALONE.snippet): string =>
  `${ref}${ID_SUFFIXES[about.kind]}`;

const optionOf = ({ start, end }: LineRange): readonly [choice: string, label: string] =>
  Bool.match(start === end, {
    onTrue: () => [`L${String(start)}`, `Line ${String(start)}`],
    onFalse: () => [
      `L${String(start)}-L${String(end)}`,
      `Lines ${String(start)} to ${String(end)}`,
    ],
  });

export const rangeChosen = (
  ranges: readonly LineRange[],
  choice: string,
): Option.Option<LineRange> =>
  pipe(
    ranges,
    Arr.findFirst((range) => {
      const [option] = optionOf(range);
      return option === choice;
    }),
  );

const lineQuestion = (
  { question, locationQuestion, ranges }: AskedLine,
  snippet: string,
): ChoiceQuestion => ({
  type: "choice",
  instructions: `Consider only the numbered source in ${snippet} If it violates this rule, select the line (or range containing that line) to annotate. Rule: ${question} Location: ${locationQuestion} If multiple violations exist, select the earliest one. Select ${UNKNOWN_CHOICE} if no violation exists or its location is unclear.`,
  criteria: {
    ...pipe(ranges, Arr.map(optionOf), Rec.fromEntries),
    [UNKNOWN_CHOICE]: "No clear source location for this violation",
  },
});

const contextNote = ({ context }: Ask, ref: string): string => {
  if (Predicate.isUndefined(context)) {
    return "";
  }
  return ` state.contexts.${ref} shows the source around it; use it only to understand the snippet.`;
};

export const questionAt = (ask: Ask, refs: Refs = ALONE): ChoiceQuestion | NoulQuestion => {
  const { about } = ask;
  const note = contextNote(ask, refs.context);
  if (about.kind === "line") {
    return lineQuestion(about, `state.snippets.${refs.snippet}.${note}`);
  }
  return {
    type: "noul",
    instructions: `Consider only snippet "${refs.snippet}" in state.snippets.${note} ${about.question}`,
  };
};
