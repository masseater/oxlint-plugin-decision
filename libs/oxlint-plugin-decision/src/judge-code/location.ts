import type { Location } from "@oxlint/plugins";
import {
  Array as Arr,
  Boolean as Bool,
  Number as Num,
  Option,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import { probabilitiesOf, rangeChosen } from "#/ask/index.ts";
import type { Answer } from "#/ask/index.ts";

import type { LineRanges } from "./asks.ts";
import type { Source } from "./match.ts";
import { numberedLines } from "./numbered-lines.ts";

export type LineRange = LineRanges[number];

/** @hime5 oxlint-plugin-decision.location.choice-option-limit */
const CHOICE_OPTION_LIMIT = 254;

/** @hime5 oxlint-plugin-decision.location.line-start */
const LINE_START = 0;

/** @hime5 oxlint-plugin-decision.location.first-line */
const FIRST_LINE = 1;

/** @hime5 oxlint-plugin-decision.location.every-line */
export const EVERY_LINE: LineRange = { start: FIRST_LINE, end: Number.POSITIVE_INFINITY };

export const rangesWithin = (snippet: string, { start, end }: LineRange): LineRanges => {
  const lines = pipe(
    numberedLines(snippet),
    Arr.filter(
      ({ text, line }) =>
        Str.isNonEmpty(Str.trim(text)) && Num.between(line, { minimum: start, maximum: end }),
    ),
  );
  return pipe(
    Arr.chunksOf(lines, Math.ceil(lines.length / CHOICE_OPTION_LIMIT)),
    Arr.map((group) => ({
      start: Arr.headNonEmpty(group).line,
      end: Arr.lastNonEmpty(group).line,
    })),
  );
};

export const selectedRange = (
  answer: Answer,
  ranges: LineRanges,
  cutoff: number,
): Option.Option<LineRange> => {
  if (answer.type === "noul") {
    return Option.none();
  }
  const { choice } = answer;
  return Rec.get(probabilitiesOf(answer), choice).pipe(
    Option.filter((probability) => probability >= cutoff),
    Option.flatMap(() => rangeChosen(ranges, choice)),
  );
};

export const locationOfLine = (
  { snippet, start }: Pick<Source, "snippet" | "start">,
  line: number,
): Location => {
  const text = pipe(
    numberedLines(snippet),
    Arr.findFirst((one) => one.line === line),
    Option.match({ onNone: () => "", onSome: (one) => one.text }),
  );
  const isFirst = line === FIRST_LINE;
  const before = Bool.match(isFirst, { onTrue: () => start.column, onFalse: () => LINE_START });
  const placed = (column: number): Location["start"] => ({
    line: start.line + line - FIRST_LINE,
    column: before + column,
  });
  return {
    start: placed(text.length - Str.trimStart(text).length),
    end: placed(Str.trimEnd(text).length),
  };
};
