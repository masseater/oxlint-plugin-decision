import { Option } from "effect";

import type { questionAt } from "#/ask/index.ts";

import type { Match } from "./match.ts";
import { linesText, numberedLines } from "./numbered-lines.ts";

export type Ask = Parameters<typeof questionAt>[0];

export type Candidates = Extract<Ask["about"], { readonly candidates: unknown }>["candidates"];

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
  { question: place }: Option.Option.Value<Match["location"]>,
  candidates: Candidates,
): Ask => askAbout(match, { kind: "line", question: match.rule.question, place, candidates });
