import { Array as Arr, Number as Num, pipe } from "effect";

import { sourceLines } from "#/source-lines.ts";

/** @hime5 oxlint-plugin-decision.numbered-lines.numbered-line */
interface NumberedLine {
  readonly text: string;
  readonly line: number;
}

/** @hime5 oxlint-plugin-decision.numbered-lines.none-above */
const NONE_ABOVE = 0;

export const numbered = (
  lines: readonly string[],
  linesAbove = NONE_ABOVE,
): readonly NumberedLine[] =>
  pipe(
    lines,
    Arr.map((text, index) => ({ text, line: Num.increment(linesAbove + index) })),
  );

export const numberedLines = (text: string): readonly NumberedLine[] => numbered(sourceLines(text));

export const linesText = (lines: readonly NumberedLine[]): string =>
  pipe(
    lines,
    Arr.map(({ text, line }) => `L${String(line)}| ${text}`),
    Arr.join("\n"),
  );
