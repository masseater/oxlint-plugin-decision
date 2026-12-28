import { Option } from "effect";

import type { Ask } from "#/ask/index.ts";

import type { Match } from "./match.ts";
import { linesText, numberedLines } from "./numbered-lines.ts";

export type LineRanges = Extract<Ask["about"], { readonly ranges: unknown }>["ranges"];

const askAbout = ({ snippet, context, location }: Match, about: Ask["about"]): Ask => {
  const text = Option.match(location, {
    onNone: () => snippet,
    onSome: () => linesText(numberedLines(snippet)),
  });
  return Option.match(Option.fromUndefinedOr(context), {
    onNone: (): Ask => ({ snippet: text, about }),
    onSome: (around) => ({ snippet: text, context: around, about }),
  });
};

export const verdictAsk = (match: Match): Ask =>
  askAbout(match, { kind: "verdict", question: match.rule.question });

export const lineAsk = (
  match: Match,
  { question: location }: Option.Option.Value<Match["location"]>,
  ranges: LineRanges,
): Ask => askAbout(match, { kind: "line", question: match.rule.question, location, ranges });
