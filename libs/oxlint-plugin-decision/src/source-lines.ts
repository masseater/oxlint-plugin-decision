import { String as Str } from "effect";

/** @hime5 oxlint-plugin-decision.source-lines.terminator */
const LINE_TERMINATOR = /\r\n|[\n\r\u2028\u2029]/u;

export const sourceLines = (text: string): readonly [string, ...string[]] =>
  Str.split(text, LINE_TERMINATOR);
