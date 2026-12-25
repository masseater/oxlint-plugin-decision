import {
  Array as Arr,
  Boolean as Bool,
  Function as Fn,
  Number as Num,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import { choiceOf, noulOf, probabilityOfChoice } from "#/read-answer.ts";

import { locates, locationQuestion, numberedLines } from "./location.ts";
import type { LocatedMatch } from "./location.ts";
import type { Answer, Ask, LineRange, Question, RequestMatch } from "./types.ts";

/** @hime5 oxlint-plugin-decision.asks.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 oxlint-plugin-decision.asks.start */
const START = 0;

/** @hime5 oxlint-plugin-decision.asks.last-single-unit */
const LAST_SINGLE_UNIT = 65_535;

/** @hime5 oxlint-plugin-decision.asks.truncation-marker */
const TRUNCATION_MARKER = "/* ...truncated */";

/** @hime5 oxlint-plugin-decision.asks.refs */
export interface Refs {
  readonly snippet: string;
  readonly context: string;
}

const wholeCharacters = (text: string, maxChars: number): number => {
  const last = Num.decrement(maxChars);
  const splitsPair = pipe(
    text,
    Str.codePointAt(last),
    Option.exists((codePoint) => codePoint > LAST_SINGLE_UNIT),
  );
  return Bool.match(splitsPair, { onTrue: () => last, onFalse: () => maxChars });
};

export const truncateSnippet: {
  (maxChars: number): (text: string) => string;
  (text: string, maxChars: number): string;
} = Fn.dual(DATA_FIRST_ARITY, (text: string, maxChars: number): string => {
  if (text.length <= maxChars) {
    return text;
  }
  const kept = Str.slice(START, wholeCharacters(text, maxChars))(text);
  return `${kept}${TRUNCATION_MARKER}`;
});

const numbered = (snippet: string): string =>
  pipe(
    numberedLines(snippet),
    Arr.map(({ text, line }) => `L${String(line)}| ${text}`),
    Arr.join("\n"),
  );

const snippetFor = (match: RequestMatch): string => {
  if (locates(match)) {
    return numbered(match.snippet);
  }
  return match.snippet;
};

const sourceOf = (match: RequestMatch): Pick<Ask, "snippet" | "context"> => {
  if (Predicate.isUndefined(match.context)) {
    return { snippet: snippetFor(match) };
  }
  return { snippet: snippetFor(match), context: match.context };
};

export const verdictAsk = (match: RequestMatch): Ask => ({
  ...sourceOf(match),
  about: { kind: "verdict", question: match.rule.question },
});

export const lineAsk: {
  (candidates: Readonly<Record<string, LineRange>>): (match: LocatedMatch) => Ask;
  (match: LocatedMatch, candidates: Readonly<Record<string, LineRange>>): Ask;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (match: LocatedMatch, candidates: Readonly<Record<string, LineRange>>): Ask => ({
    ...sourceOf(match),
    about: {
      kind: "line",
      question: match.rule.question,
      place: match.rule.location.question,
      candidates,
    },
  }),
);

const contextNote = ({ context }: Ask, ref: string): string => {
  if (Predicate.isUndefined(context)) {
    return "";
  }
  return ` state.contexts.${ref} shows the source around it; use it only to understand the snippet.`;
};

export const questionAt: {
  (refs: Refs): (ask: Ask) => Question;
  (ask: Ask, refs: Refs): Question;
} = Fn.dual(DATA_FIRST_ARITY, (ask: Ask, refs: Refs): Question => {
  const { about } = ask;
  if (about.kind === "line") {
    return locationQuestion(about, refs.snippet);
  }
  return {
    type: "noul",
    instructions: `Consider only snippet "${refs.snippet}" in state.snippets.${contextNote(ask, refs.context)} ${about.question}`,
  };
});

/** @hime5 oxlint-plugin-decision.asks.alone */
export const ALONE: Refs = { snippet: "s0", context: "c0" };

export const fits: {
  (answer: Answer): (ask: Ask) => boolean;
  (ask: Ask, answer: Answer): boolean;
} = Fn.dual(DATA_FIRST_ARITY, (ask: Ask, answer: Answer): boolean => {
  const question = questionAt(ask, ALONE);
  if (question.type === "noul") {
    return Option.isSome(noulOf(answer));
  }
  return Option.exists(
    choiceOf(answer),
    (chosen) =>
      Rec.has(question.criteria, chosen.choice) && Option.isSome(probabilityOfChoice(chosen)),
  );
});
