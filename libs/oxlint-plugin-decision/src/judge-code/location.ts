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

import { probabilitiesOf } from "#/ask/index.ts";

import type { Candidates } from "./asks.ts";
import { numberedLines } from "./numbered-lines.ts";

export type LineRange = Candidates[string];

type Answer = Parameters<typeof probabilitiesOf>[0];

/** @hime5 oxlint-plugin-decision.location.choice-option-limit */
const CHOICE_OPTION_LIMIT = 254;

/** @hime5 oxlint-plugin-decision.location.every-line */
export const EVERY_LINE: LineRange = { start: 1, end: Number.POSITIVE_INFINITY };

const rangeKey = ({ start, end }: LineRange): string =>
  Bool.match(start === end, {
    onTrue: () => `L${String(start)}`,
    onFalse: () => `L${String(start)}-L${String(end)}`,
  });

export const locationCandidates = (snippet: string, { start, end }: LineRange): Candidates => {
  const lines = pipe(
    numberedLines(snippet),
    Arr.filter(
      ({ text, line }) =>
        Str.isNonEmpty(Str.trim(text)) && Num.between(line, { minimum: start, maximum: end }),
    ),
  );
  return pipe(
    Arr.chunksOf(lines, Math.ceil(lines.length / CHOICE_OPTION_LIMIT)),
    Arr.map((group): readonly [string, LineRange] => {
      const range = { start: Arr.headNonEmpty(group).line, end: Arr.lastNonEmpty(group).line };
      return [rangeKey(range), range];
    }),
    Rec.fromEntries,
  );
};

export const selectedRange = (
  answer: Answer,
  candidates: Candidates,
  cutoff: number,
): Option.Option<LineRange> => {
  if (answer.type === "noul") {
    return Option.none();
  }
  const { choice } = answer;
  return Rec.get(probabilitiesOf(answer), choice).pipe(
    Option.filter((probability) => probability >= cutoff),
    Option.flatMap(() => Rec.get(candidates, choice)),
  );
};

export const locationOfLine = (snippet: string, line: number): Location => {
  const text = pipe(
    numberedLines(snippet),
    Arr.findFirst((one) => one.line === line),
    Option.match({ onNone: () => "", onSome: (one) => one.text }),
  );
  return {
    start: { line, column: text.length - Str.trimStart(text).length },
    end: { line, column: Str.trimEnd(text).length },
  };
};
