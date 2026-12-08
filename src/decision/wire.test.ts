import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, Record as Rec, pipe } from "effect";

import type { DecisionRequest, Question } from "./types.ts";
import { fileRequestsFor, mergeResponses, snippetRequestsFor } from "./wire.ts";

/** @hime5 oxlint-plugin-decision.test.wire.timeout Time limit for each wire test, in milliseconds. */
const TIMEOUT = 120_000;

/** @hime5 oxlint-plugin-decision.test.wire.model Model named in every request and response of the cases. */
const MODEL = "@cf/cloudflare/clef-flash";

/** @hime5 oxlint-plugin-decision.test.wire.max-questions Most questions one request may carry, which the first chunk should fill. */
const MAX_QUESTIONS = 64;

/** @hime5 oxlint-plugin-decision.test.wire.over-limit Question count one over the per-request limit, forcing a second chunk. */
const OVER_LIMIT = 65;

/** @hime5 oxlint-plugin-decision.test.wire.yes-probability Probability of an affirmative answer used in the merged responses. */
const YES = 0.9;

/** @hime5 oxlint-plugin-decision.test.wire.first-ref Number the generated snippet refs start from. */
const FIRST = 1;

/** @hime5 oxlint-plugin-decision.test.wire.rest Questions left over for the second chunk. */
const REST = 1;

const noul = (instructions: string): Question => ({ type: "noul", instructions });

const refsUpTo = (count: number): readonly string[] =>
  pipe(
    Arr.range(FIRST, count),
    Arr.map((index) => `s${String(index)}`),
  );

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

/** @hime5 oxlint-plugin-decision.test.wire.two-snippets Request with two snippets in different files, each carrying its context and question. */
const twoSnippets: DecisionRequest = {
  model: MODEL,
  state: { snippets: { s0: "f()", s1: "g()" }, contexts: { s0: "file a", s1: "file b" } },
  questions: { s0: noul("Is f risky?"), s1: noul("Is g risky?") },
};

/** @hime5 oxlint-plugin-decision.test.wire.splits-by-snippet Checks that a request is split into one request per snippet, each keeping its own context and question. */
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

/** @hime5 oxlint-plugin-decision.test.wire.chunks-large-requests Checks that a file with more questions than the limit is sent as a full chunk and a remainder. */
const chunksLargeRequests = Effect.sync(() => {
  const wires = fileRequestsFor(manySnippets(OVER_LIMIT));
  const sizes = pipe(
    wires,
    Arr.map(({ questions }) => Rec.size(questions)),
  );
  deepStrictEqual(sizes, [MAX_QUESTIONS, REST]);
});

/** @hime5 oxlint-plugin-decision.test.wire.yes-answer Affirmative answer given to each question in the merged responses. */
const yes = { type: "noul", noul: YES } as const;

/** @hime5 oxlint-plugin-decision.test.wire.merges-answers Checks that the answers of several responses are combined into one response. */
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
