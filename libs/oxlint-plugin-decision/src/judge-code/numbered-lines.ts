import { Array as Arr, Number as Num, pipe } from "effect";

import { sourceLines } from "#/source-lines.ts";

/** @hime5 oxlint-plugin-decision.numbered-lines.numbered-line */
interface NumberedLine {
  readonly text: string;
  readonly line: number;
}

export const numberedLines = (source: string): readonly NumberedLine[] =>
  pipe(
    sourceLines(source),
    Arr.map((text, index) => ({ text, line: Num.increment(index) })),
  );

export const linesText = (lines: readonly NumberedLine[]): string =>
  pipe(
    lines,
    Arr.map(({ text, line }) => `L${String(line)}| ${text}`),
    Arr.join("\n"),
  );
