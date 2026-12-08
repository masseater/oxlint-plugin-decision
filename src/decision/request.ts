import {
  Array as Arr,
  Boolean as Bool,
  Number as Num,
  Option,
  Predicate,
  String as Str,
  Record as Rec,
  pipe,
  Function as Fn,
} from "effect";

import { questionFor, verdictOf } from "./answer.ts";
import {
  EVERY_LINE,
  locates,
  locationCandidates,
  locationQuestion,
  numberedLines,
  validChoice,
} from "./location.ts";
import type { ChoiceCriteria } from "./location.ts";
import type {
  Answers,
  DecisionRequest,
  DecisionResponse,
  Question,
  RequestMatch,
  Verdict,
  Verdicts,
} from "./types.ts";

/**
 * Argument count at which the dual functions here take their data first instead of returning a
 * curried form.
 * @hime5 oxlint-plugin-decision.request.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * First line number, decremented to the zero index used when slicing text.
 * @hime5 oxlint-plugin-decision.request.first-line
 */
const FIRST_LINE = 1;

/**
 * Suffix that marks a question asking where in a snippet a finding is.
 * @hime5 oxlint-plugin-decision.request.location-suffix
 */
const LOCATION_SUFFIX = "_location";

/**
 * Comment appended to a snippet cut short so the model knows text is missing.
 * @hime5 oxlint-plugin-decision.request.truncation-marker
 */
const TRUNCATION_MARKER = "/* ...truncated */";

/** Id under which the snippet of the match at a position is sent. */
export const refAt = (index: number): string => `s${String(index)}`;

/** Id of the location question that belongs to a snippet. */
export const locationRefOf = (ref: string): string => `${ref}${LOCATION_SUFFIX}`;

/** Recovers the snippet id from a question id, stripping a location suffix when present. */
export const snippetRefOf = (questionId: string): string =>
  Bool.match(Str.endsWith(LOCATION_SUFFIX)(questionId), {
    onTrue: () => Str.slice(Num.decrement(FIRST_LINE), -LOCATION_SUFFIX.length)(questionId),
    onFalse: () => questionId,
  });

/** Cuts text to a maximum length and marks the cut so requests stay within size. */
export const truncateSnippet: {
  (maxChars: number): (text: string) => string;
  (text: string, maxChars: number): string;
} = Fn.dual(DATA_FIRST_ARITY, (text: string, maxChars: number): string =>
  Bool.match(text.length <= maxChars, {
    onTrue: () => text,
    onFalse: () => `${Str.slice(Num.decrement(FIRST_LINE), maxChars)(text)}${TRUNCATION_MARKER}`,
  }),
);

/** Prefixes every line of a snippet with its line number so the model can point at lines. */
const numbered = (snippet: string): string =>
  pipe(
    numberedLines(snippet),
    Arr.map(({ text, line }) => `L${String(line)}| ${text}`),
    Arr.join("\n"),
  );

/**
 * Sentence telling the model that surrounding source exists for a snippet and is only for
 * understanding it.
 */
const contextNote = (match: RequestMatch, ref: string): string => {
  if (Predicate.isUndefined(match.context)) {
    return "";
  }
  return ` state.contexts.${ref} shows the source around it; use it only to understand the snippet.`;
};

/** Builds the rule's own question about one snippet, keyed by the snippet id. */
const mainQuestionFor = (match: RequestMatch, ref: string): readonly [string, Question] => [
  ref,
  questionFor(
    match.rule.answer,
    `Consider only snippet "${ref}" in state.snippets.${contextNote(match, ref)} ${match.rule.question}`,
  ),
];

/**
 * Questions asked about one match, adding a location question when the rule must point at a line.
 */
const questionsFor = (
  match: RequestMatch,
  ref: string,
): readonly (readonly [string, Question])[] => {
  if (!locates(match)) {
    return [mainQuestionFor(match, ref)];
  }
  return [
    mainQuestionFor(match, ref),
    [
      locationRefOf(ref),
      locationQuestion(match, ref, locationCandidates(match.snippet, EVERY_LINE)),
    ],
  ];
};

/** Text sent for a match, line-numbered when the model must locate the finding. */
const snippetFor = (match: RequestMatch): string => {
  if (locates(match)) {
    return numbered(match.snippet);
  }
  return match.snippet;
};

/** Collects the surrounding source of matches that have it, keyed by snippet id. */
const contextsOf = (
  matches: readonly RequestMatch[],
): Readonly<{ contexts?: Readonly<Record<string, string>> }> => {
  const contexts = pipe(
    matches,
    Arr.flatMap((match, index) =>
      Option.fromUndefinedOr(match.context).pipe(
        Option.map((text) => [refAt(index), text] as const),
        Option.toArray,
      ),
    ),
  );
  if (Arr.isReadonlyArrayEmpty(contexts)) {
    return {};
  }
  return { contexts: Rec.fromEntries(contexts) };
};

/**
 * Turns the matches of a lint run into one decision request with snippets, contexts and questions
 * for a model.
 */
export const buildRequest: {
  (matches: readonly RequestMatch[]): (model: string) => DecisionRequest;
  (model: string, matches: readonly RequestMatch[]): DecisionRequest;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (model: string, matches: readonly RequestMatch[]): DecisionRequest => ({
    model,
    state: {
      snippets: Rec.fromEntries(
        pipe(
          matches,
          Arr.map((match, index) => [refAt(index), snippetFor(match)]),
        ),
      ),
      ...contextsOf(matches),
    },
    questions: Rec.fromEntries(
      pipe(
        matches,
        Arr.flatMap((match, index) => questionsFor(match, refAt(index))),
      ),
    ),
  }),
);

/** Lists the choice questions of a request with the criteria an answer must meet. */
const choiceQuestionsOf = (
  request: DecisionRequest,
): readonly (readonly [string, ChoiceCriteria])[] =>
  pipe(
    Rec.toEntries(request.questions),
    Arr.flatMap(([id, question]) => {
      if (question.type === "choice") {
        return [[id, question.criteria] as const];
      }
      return [];
    }),
  );

/** Lists a request's questions other than location questions. */
const mainQuestionsOf = (request: DecisionRequest): readonly (readonly [string, Question])[] =>
  pipe(
    Rec.toEntries(request.questions),
    Arr.filter(([id]) => !Str.endsWith(LOCATION_SUFFIX)(id)),
  );

/** Reads the verdict for one question from the answers, throwing when it is missing or invalid. */
const resultOf = (
  answers: Answers,
  [ref, question]: readonly [string, Question],
): readonly [string, Verdict] => [
  ref,
  Option.getOrThrowWith(
    verdictOf(question, answers[ref]),
    () => new Error(`response has no valid answer for "${ref}"`),
  ),
];

/**
 * Reads a decision response into verdicts per snippet and tells whether every choice answer is
 * valid.
 */
export const parseVerdicts: {
  (request: DecisionRequest): (response: DecisionResponse) => Verdicts;
  (response: DecisionResponse, request: DecisionRequest): Verdicts;
} = Fn.dual(DATA_FIRST_ARITY, (response: DecisionResponse, request: DecisionRequest): Verdicts => {
  const { model, answers } = Option.getOrThrowWith(
    Option.liftPredicate(response, ({ model: served }) => Str.isNonEmpty(served)),
    () => new Error("response has no model id"),
  );
  const results = Rec.fromEntries(
    pipe(
      mainQuestionsOf(request),
      Arr.map((entry) => resultOf(answers, entry)),
    ),
  );
  const complete = pipe(
    choiceQuestionsOf(request),
    Arr.every(([id, criteria]) => validChoice(answers[id], criteria)),
  );
  return { model, results, answers, complete };
});
