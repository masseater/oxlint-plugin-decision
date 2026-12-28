import { Array as Arr, MutableRef, Number as Num, pipe } from "effect";

import { sourceLines } from "#/source-lines.ts";

/** @hime5 oxlint-plugin-decision.numbered-lines.numbered-line */
interface NumberedLine {
  readonly text: string;
  readonly line: number;
}

/** @hime5 oxlint-plugin-decision.numbered-lines.numbered-text */
interface NumberedText {
  readonly text: string;
  readonly lines: readonly NumberedLine[];
}

const numbered = (text: string): NumberedText => ({
  text,
  lines: pipe(
    sourceLines(text),
    Arr.map((line, index) => ({ text: line, line: Num.increment(index) })),
  ),
});

/** @hime5 oxlint-plugin-decision.numbered-lines.last-numbered */
const lastNumbered = MutableRef.make(numbered(""));

export const numberedLines = (text: string): readonly NumberedLine[] => {
  if (MutableRef.get(lastNumbered).text !== text) {
    MutableRef.set(lastNumbered, numbered(text));
  }
  return MutableRef.get(lastNumbered).lines;
};

export const linesText = (lines: readonly NumberedLine[]): string =>
  pipe(
    lines,
    Arr.map(({ text, line }) => `L${String(line)}| ${text}`),
    Arr.join("\n"),
  );
