import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, Record as Rec, pipe } from "effect";

import type { DecisionRequest, Question } from "./types.ts";
import { fileRequestsFor, mergeResponses, snippetRequestsFor } from "./wire.ts";

/**
 * Time limit for each wire test, in milliseconds.
 * @hime5 oxlint-plugin-decision.test.wire.timeout
 */
const TIMEOUT = 120_000;

/**
 * Model named in every request and response of the cases.
 * @hime5 oxlint-plugin-decision.test.wire.model
 */
const MODEL = "@cf/cloudflare/clef-flash";

/**
 * Most questions one request may carry, which the first chunk should fill.
 * @hime5 oxlint-plugin-decision.test.wire.max-questions
 */
const MAX_QUESTIONS = 64;

/**
 * Question count one over the per-request limit, forcing a second chunk.
 * @hime5 oxlint-plugin-decision.test.wire.over-limit
 */
const OVER_LIMIT = 65;

/**
 * Probability of an affirmative answer used in the merged responses.
 * @hime5 oxlint-plugin-decision.test.wire.yes-probability
 */
const YES = 0.9;

/**
 * Number the generated snippet refs start from.
 * @hime5 oxlint-plugin-decision.test.wire.first-ref
 */
const FIRST = 1;

/**
 * Questions left over for the second chunk.
 * @hime5 oxlint-plugin-decision.test.wire.rest
 */
const REST = 1;

/** Builds a yes-or-no question with the given instructions. */
const noul = (instructions: string): Question => ({ type: "noul", instructions });

/** Generates snippet refs numbered from one up to a count. */
const refsUpTo = (count: number): readonly string[] =>
  pipe(
    Arr.range(FIRST, count),
    Arr.map((index) => `s${String(index)}`),
  );

/** Builds a request with the given number of snippets, each with one question, to test chunking. */
const manySnippets = (count: number): DecisionRequest => ({
  model: MODEL,
  state: {
    snippets: Rec.fromEntries(
      pipe(
        refsUpTo(count),
        Arr.map((ref) => [ref, "f()"]),
      ),
    ),
  },
  questions: Rec.fromEntries(
    pipe(
      refsUpTo(count),
      Arr.map((ref) => [ref, noul("Is f risky?")]),
    ),
  ),
});

/**
 * Request with two snippets in different files, each carrying its context and question.
 * @hime5 oxlint-plugin-decision.test.wire.two-snippets
 */
const twoSnippets: DecisionRequest = {
  model: MODEL,
  state: { snippets: { s0: "f()", s1: "g()" }, contexts: { s0: "file a", s1: "file b" } },
  questions: { s0: noul("Is f risky?"), s1: noul("Is g risky?") },
};

/**
 * Checks that a request is split into one request per snippet, each keeping its own context and
 * question.
 * @hime5 oxlint-plugin-decision.test.wire.splits-by-snippet
 */
const splitsBySnippet = Effect.sync(() => {
  deepStrictEqual(snippetRequestsFor(twoSnippets), [
    {
      model: MODEL,
      state: { snippets: { s0: "f()" }, contexts: { s0: "file a" } },
      questions: { s0: noul("Is f risky?") },
    },
    {
      model: MODEL,
      state: { snippets: { s1: "g()" }, contexts: { s1: "file b" } },
      questions: { s1: noul("Is g risky?") },
    },
  ]);
});

/**
 * Checks that a file with more questions than the limit is sent as a full chunk and a remainder.
 * @hime5 oxlint-plugin-decision.test.wire.chunks-large-requests
 */
const chunksLargeRequests = Effect.sync(() => {
  const wires = fileRequestsFor(manySnippets(OVER_LIMIT));
  const sizes = pipe(
    wires,
    Arr.map(({ questions }) => Rec.size(questions)),
  );
  deepStrictEqual(sizes, [MAX_QUESTIONS, REST]);
});

/**
 * Affirmative answer given to each question in the merged responses.
 * @hime5 oxlint-plugin-decision.test.wire.yes-answer
 */
const yes = { type: "noul", noul: YES } as const;

/**
 * Checks that the answers of several responses are combined into one response.
 * @hime5 oxlint-plugin-decision.test.wire.merges-answers
 */
const mergesAnswers = Effect.sync(() => {
  const merged = mergeResponses([
    { model: MODEL, answers: { s0: yes } },
    { model: MODEL, answers: { s1: yes } },
  ]);
  deepStrictEqual(merged, { model: MODEL, answers: { s0: yes, s1: yes } });
});

layer(nodeServices, { excludeTestServices: true })("wire requests", (it) => {
  it.effect("sends one request per snippet", () => splitsBySnippet, TIMEOUT);

  it.effect("splits a file with more than 64 questions", () => chunksLargeRequests, TIMEOUT);

  it.effect("merges the answers of every request", () => mergesAnswers, TIMEOUT);
});
