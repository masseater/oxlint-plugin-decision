import { Array as Arr, Option, Predicate, pipe, Record as Rec } from "effect";

import { snippetRefOf } from "./request.ts";
import type { DecisionRequest, DecisionResponse, Question } from "./types.ts";

/**
 * Largest number of questions sent in one model request, so a file with many matches is split into
 * several calls.
 * @hime5 oxlint-plugin-decision.wire.max-questions
 */
const MAX_QUESTIONS = 64;

/**
 * Snippets and optional context texts a request carries, keyed by snippet reference, that the
 * questions point into.
 */
type State = DecisionRequest["state"];

/**
 * Request actually sent to a provider: the model and the state with one chunk of questions small
 * enough for a single call.
 */
export interface WireRequest extends Readonly<Pick<DecisionRequest, "model" | "state">> {
  readonly questions: Readonly<Record<string, Question>>;
}

/** Keeps just the entry for one snippet reference, or nothing when that reference is missing. */
const only = (
  entries: Readonly<Record<string, string>>,
  ref: string,
): Readonly<Record<string, string>> =>
  Option.match(Option.fromUndefinedOr(entries[ref]), {
    onNone: () => ({}),
    onSome: (text) => ({ [ref]: text }),
  });

/**
 * Narrows request state to one snippet and its context, so a per-snippet request does not send the
 * other snippets.
 */
const stateOf = ({ snippets, contexts }: State, ref: string): State => {
  if (Predicate.isUndefined(contexts)) {
    return { snippets: only(snippets, ref) };
  }
  return { snippets: only(snippets, ref), contexts: only(contexts, ref) };
};

/**
 * Splits a request into chunks under the question limit while keeping the whole file state, for
 * providers that read every snippet together.
 */
export const fileRequestsFor = (
  request: DecisionRequest,
): Arr.NonEmptyReadonlyArray<WireRequest> => {
  const wires = pipe(
    Arr.chunksOf(Rec.toEntries(request.questions), MAX_QUESTIONS),
    Arr.map((chunk): WireRequest => ({ ...request, questions: Rec.fromEntries(chunk) })),
  );
  if (Arr.isReadonlyArrayNonEmpty(wires)) {
    return wires;
  }
  return [request];
};

/**
 * Splits a request per snippet, each carrying only its own text and context, then chunks each by
 * the question limit.
 */
export const snippetRequestsFor = (
  request: DecisionRequest,
): Arr.NonEmptyReadonlyArray<WireRequest> => {
  const bySnippet = Arr.groupBy(Rec.toEntries(request.questions), ([id]) => snippetRefOf(id));
  const wires = pipe(
    Rec.toEntries(bySnippet),
    Arr.flatMap(([ref, questions]) =>
      pipe(
        Arr.chunksOf(questions, MAX_QUESTIONS),
        Arr.map((chunk): WireRequest => ({
          model: request.model,
          state: stateOf(request.state, ref),
          questions: Rec.fromEntries(chunk),
        })),
      ),
    ),
  );
  if (Arr.isReadonlyArrayNonEmpty(wires)) {
    return wires;
  }
  return [request];
};

/** Joins the answers of the split calls back into one response under the model of the first. */
export const mergeResponses = (
  responses: Arr.NonEmptyReadonlyArray<DecisionResponse>,
): DecisionResponse => ({
  model: Arr.headNonEmpty(responses).model,
  answers: pipe(
    responses,
    Arr.flatMap(({ answers }) => Rec.toEntries(answers)),
    Rec.fromEntries,
  ),
});
