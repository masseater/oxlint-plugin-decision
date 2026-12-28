import { Option } from "effect";

import type { Ask } from "#/ask/index.ts";

import type { Match } from "./match.ts";
import { linesText, numberedLines } from "./numbered-lines.ts";

export type LineRanges = Extract<Ask["about"], { readonly ranges: unknown }>["ranges"];

const askAbout = (
  { snippet, context }: Pick<Match, "context" | "snippet">,
  about: Ask["about"],
): Ask =>
  Option.match(Option.fromUndefinedOr(context), {
    onNone: (): Ask => ({ snippet, about }),
    onSome: (around) => ({ snippet, context: around, about }),
  });

export const verdictAsk = (match: Match): Ask =>
  askAbout(match, { kind: "verdict", question: match.rule.question });

export const lineAsk = (
  match: Match,
  { question: locationQuestion }: Option.Option.Value<Match["rule"]["locationQuestion"]>,
  ranges: LineRanges,
): Ask =>
  askAbout(
    { ...match, snippet: linesText(numberedLines(match.snippet)) },
    { kind: "line", question: match.rule.question, locationQuestion, ranges },
  );
