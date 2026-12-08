import {
  Array as Arr,
  Boolean as Bool,
  Function as Fn,
  Number as Num,
  Option,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import { LOCATION_SUFFIX } from "./mock-body.test.support.ts";
import type { Body, Question } from "./mock-body.test.support.ts";

/**
 * Argument count at which the mock answer is called data-first rather than curried.
 * @hime5 oxlint-plugin-decision.test.mock-answers.data-first-arity
 */
const DATA_FIRST_ARITY_3 = 3;

/**
 * Text in a test snippet that the mock decider treats as personal data.
 * @hime5 oxlint-plugin-decision.test.mock-answers.pii-marker
 */
const PII_MARKER = "user.email, user.phone";

/**
 * Text a snippet must contain for the mock decider to answer yes to a question on each topic.
 * @hime5 oxlint-plugin-decision.test.mock-answers.marker-by-question
 */
const MARKER_BY_QUESTION: Readonly<Record<string, string>> = {
  "personal data": PII_MARKER,
  "reading or fetching data": "loaded",
  "language model": String.raw`refunds.\n\n`,
};

/**
 * Score the mock decider gives when a snippet shows what a question asks about.
 * @hime5 oxlint-plugin-decision.test.mock-answers.yes
 */
const YES = 0.95;

/**
 * Score the mock decider gives when a snippet does not show what a question asks about.
 * @hime5 oxlint-plugin-decision.test.mock-answers.no
 */
const NO = 0.05;

/**
 * Confident probability the mock decider attaches to a chosen answer.
 * @hime5 oxlint-plugin-decision.test.mock-answers.sure
 */
const SURE = 0.99;

/**
 * Low probability used to test how the plugin handles an uncertain location answer.
 * @hime5 oxlint-plugin-decision.test.mock-answers.unsure
 */
const UNSURE = 0.6;

/**
 * Zero count of requests, also used as the zero token usage and cost the mock reports.
 * @hime5 oxlint-plugin-decision.test.mock-answers.no-hits
 */
export const NO_HITS = 0;

/**
 * Count of the first request the mock server receives, when a scenario drops an answer once.
 * @hime5 oxlint-plugin-decision.test.mock-answers.first-hit
 */
export const FIRST_HIT = 1;

/**
 * Count of the second request, when the refinement scenario drops an answer once.
 * @hime5 oxlint-plugin-decision.test.mock-answers.second-hit
 */
const SECOND_HIT = 2;

/**
 * Choice the mock returns when no criterion matches or a scenario asks for an unknown location.
 * @hime5 oxlint-plugin-decision.test.mock-answers.unknown-choice
 */
const UNKNOWN_CHOICE = "unknown";

/**
 * Reads the line number from the prefix of a numbered snippet line.
 * @hime5 oxlint-plugin-decision.test.mock-answers.located-line
 */
const LOCATED_LINE = /^L(?<line>\d+)\|/u;

/**
 * Reads the first and last line of a location criterion such as L3-L5.
 * @hime5 oxlint-plugin-decision.test.mock-answers.range-key
 */
const RANGE_KEY = /^L(?<start>\d+)(?:-L(?<end>\d+))?$/u;

/** Reads a record entry as an Option, so missing keys need no undefined checks. */
const lookup = <Value>(
  record: Readonly<Record<string, Value>>,
  key: string,
): Option.Option<Value> => Option.fromUndefinedOr(record[key]);

/** Code the request sent for a question, or empty text when there is none. */
const snippetOf = (body: Body, ref: string): string =>
  Option.getOrElse(lookup(body.state.snippets, ref), () => "");

/** Answers yes when a snippet holds the marker for the question's topic and no otherwise. */
const scoreFor = (question: string, snippet: string): number =>
  Arr.findFirst(Rec.toEntries(MARKER_BY_QUESTION), ([topic]) => Str.includes(topic)(question)).pipe(
    Option.filter(([, marker]) => Str.includes(marker)(snippet)),
    Option.match({ onNone: () => NO, onSome: () => YES }),
  );

/** Tells whether a request asks only location questions, as the refinement pass does. */
export const isRefinement = (body: Body): boolean =>
  pipe(
    Rec.keys(body.questions),
    Arr.every((ref) => Str.endsWith(LOCATION_SUFFIX)(ref)),
  );

/** Line number of the snippet line holding personal data, or NaN when none is found. */
const markedLine = (snippet: string): number =>
  Arr.findFirst(Str.split(snippet, "\n"), (text) => Str.includes(PII_MARKER)(text)).pipe(
    Option.flatMap((text) => Option.fromNullishOr(LOCATED_LINE.exec(text))),
    Option.flatMap((found) => Option.fromUndefinedOr(found.groups)),
    Option.flatMap((groups) => lookup(groups, "line")),
    Option.match({ onNone: () => Number.NaN, onSome: Number }),
  );

/** Tells whether a location criterion covers a line. */
const keyContains = (key: string, line: number): boolean =>
  Option.fromNullishOr(RANGE_KEY.exec(key)).pipe(
    Option.flatMap((found) => Option.fromUndefinedOr(found.groups)),
    Option.exists((groups) => {
      const start = Number(groups["start"]);
      const end = Number(Option.getOrElse(lookup(groups, "end"), () => groups["start"]));
      return Num.between(line, { minimum: start, maximum: end });
    }),
  );

/** Location criterion covering the personal data line, or the unknown choice. */
const selectedChoice = (body: Body, ref: string, token: string): string => {
  if (token === "location-unknown") {
    return UNKNOWN_CHOICE;
  }
  const line = markedLine(snippetOf(body, Str.replace(LOCATION_SUFFIX, "")(ref)));
  return lookup(body.questions, ref).pipe(
    Option.flatMap((question) => Option.fromUndefinedOr(question.criteria)),
    Option.flatMap((criteria) =>
      Arr.findFirst(Rec.keys(criteria), (key) => keyContains(key, line)),
    ),
    Option.getOrElse(() => UNKNOWN_CHOICE),
  );
};

/** Mock answer to a location question, with lower confidence in the uncertain scenario. */
const choiceAnswer = (body: Body, ref: string, token: string): unknown => {
  const choice = selectedChoice(body, ref, token);
  let probability = SURE;
  if (token === "location-uncertain") {
    probability = UNSURE;
  }
  return { type: "choice", choice, probabilities: { [choice]: probability } };
};

/**
 * Mock yes or no score for a question, forced by some scenarios and otherwise read from the
 * snippet.
 */
const noulScore = (body: Body, ref: string, token: string): number => {
  if (token === "location-always-positive") {
    return SURE;
  }
  if (token === "location-no-violation") {
    return NO;
  }
  const instructions = lookup(body.questions, ref).pipe(
    Option.match({ onNone: () => "", onSome: (question) => question.instructions }),
  );
  return scoreFor(instructions, snippetOf(body, ref));
};

/** Tells whether a scenario leaves out a location answer on this request to test retries. */
const skipsChoice = (body: Body, token: string, hits: number): boolean =>
  (token === "location-missing-once" && hits === FIRST_HIT) ||
  (token === "refinement-missing-once" && isRefinement(body) && hits === SECOND_HIT);

/**
 * Mock answer to a non-location choice question, picking the last label when the snippet is flagged
 * and the first otherwise.
 */
const labelAnswer = (body: Body, ref: string, question: Question): unknown => {
  const labels = Option.fromUndefinedOr(question.criteria).pipe(
    Option.getOrElse(() => ({})),
    Rec.keys,
  );
  const flagged = scoreFor(question.instructions, snippetOf(body, ref)) === YES;
  const choice = Option.getOrElse(
    Bool.match(flagged, { onTrue: () => Arr.last(labels), onFalse: () => Arr.head(labels) }),
    () => UNKNOWN_CHOICE,
  );
  return { type: "choice", choice, probabilities: { [choice]: SURE } };
};

/** Mock answers for one question of a request, possibly none when a scenario drops it. */
const answerOf =
  (body: Body, token: string, hits: number) =>
  ([ref, question]: readonly [string, Body["questions"][string]]): readonly [string, unknown][] => {
    if (question.type !== "choice") {
      return [[ref, { type: "noul", noul: noulScore(body, ref, token) }]];
    }
    if (!Str.endsWith(LOCATION_SUFFIX)(ref)) {
      return [[ref, labelAnswer(body, ref, question)]];
    }
    if (skipsChoice(body, token, hits)) {
      return [];
    }
    return [[ref, choiceAnswer(body, ref, token)]];
  };

/** Response body the mock decision server returns for a request in a given test scenario. */
export const answer: {
  (token: string, hits: number): (body: Body) => unknown;
  (body: Body, token: string, hits: number): unknown;
} = Fn.dual(DATA_FIRST_ARITY_3, (body: Body, token: string, hits: number): unknown => {
  const answers = Rec.fromEntries(
    pipe(
      Rec.toEntries(body.questions),
      Arr.flatMap((entry) => answerOf(body, token, hits)(entry)),
    ),
  );
  let model = "mock-decider";
  if (body.model === "jev-1.2") {
    model = "mock-second";
  }
  return {
    model,
    answers,
    usage: { input_tokens: NO_HITS, output_tokens: NO_HITS, cost: NO_HITS },
  };
});
