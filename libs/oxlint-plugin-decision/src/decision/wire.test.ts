import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";
import { array, boolean, record, string } from "fast-check";

import type { DecisionRequest, DecisionResponse, Question } from "./types.ts";
import { fileRequestsFor, mergeResponses, snippetRequestsFor } from "./wire.ts";
import type { WireRequest } from "./wire.ts";

/** @hime5 oxlint-plugin-decision.test.wire.runs */
const RUNS = 200;

/** @hime5 oxlint-plugin-decision.test.wire.one */
const ONE = 1;

/** @hime5 oxlint-plugin-decision.test.wire.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 oxlint-plugin-decision.test.wire.model */
const MODEL = "jev-latest";

/** @hime5 oxlint-plugin-decision.test.wire.max-questions */
const MAX_QUESTIONS = 64;

/** @hime5 oxlint-plugin-decision.test.wire.most-snippets */
const MOST_SNIPPETS = 80;

/** @hime5 oxlint-plugin-decision.test.wire.yes-probability */
const YES = 0.9;

/** @hime5 oxlint-plugin-decision.test.wire.location-suffix */
const LOCATION_SUFFIX = "_location";

/** @hime5 oxlint-plugin-decision.test.wire.sent-snippet */
interface SentSnippet {
  readonly text: string;
  readonly around?: string;
  readonly located: boolean;
}

/** @hime5 oxlint-plugin-decision.test.wire.plan */
interface Plan {
  readonly snippets: readonly SentSnippet[];
  readonly perSnippet: boolean;
}

/** @hime5 oxlint-plugin-decision.test.wire.expected */
interface Expected {
  readonly asked: readonly (readonly [string, string, string | undefined])[];
  readonly carried: readonly (readonly string[])[];
  readonly requests: number;
}

const refAt = (index: number): string => `s${String(index)}`;

const refOf = (id: string): string => Str.replace(LOCATION_SUFFIX, "")(id);

const idsAt = ({ located }: SentSnippet, index: number): readonly string[] => {
  if (located) {
    return [refAt(index), `${refAt(index)}${LOCATION_SUFFIX}`];
  }
  return [refAt(index)];
};

const questionOf = (id: string): Question => ({ type: "noul", instructions: `Is ${id} risky?` });

const contextsOf = (snippets: readonly SentSnippet[]): Readonly<Record<string, string>> =>
  Rec.fromEntries(
    pipe(
      snippets,
      Arr.flatMap(({ around }, index) => {
        if (Predicate.isUndefined(around)) {
          return [];
        }
        return [[refAt(index), around] as const];
      }),
    ),
  );

const requestOf = (snippets: readonly SentSnippet[]): DecisionRequest => ({
  model: MODEL,
  state: {
    snippets: Rec.fromEntries(
      pipe(
        snippets,
        Arr.map(({ text }, index) => [refAt(index), text]),
      ),
    ),
    contexts: contextsOf(snippets),
  },
  questions: Rec.fromEntries(
    pipe(
      snippets,
      Arr.flatMap(idsAt),
      Arr.map((id) => [id, questionOf(id)]),
    ),
  ),
});

const askedIn = ({
  state: { snippets, contexts = {} },
  questions,
}: WireRequest): readonly (readonly [string, string | undefined, string | undefined])[] =>
  pipe(
    Rec.keys(questions),
    Arr.map((id) => [id, snippets[refOf(id)], contexts[refOf(id)]] as const),
  );

const carriedIn = (
  { perSnippet }: Plan,
  wires: readonly WireRequest[],
): readonly (readonly string[])[] => {
  if (!perSnippet) {
    return [];
  }
  return pipe(
    wires,
    Arr.map(({ state: { snippets, contexts = {} } }) => [
      ...Rec.keys(snippets),
      ...Rec.keys(contexts),
    ]),
  );
};

const wiresOf = ({ snippets, perSnippet }: Plan): Arr.NonEmptyReadonlyArray<WireRequest> => {
  if (perSnippet) {
    return snippetRequestsFor(requestOf(snippets));
  }
  return fileRequestsFor(requestOf(snippets));
};

const answersTo = ({ questions }: WireRequest): DecisionResponse => ({
  model: MODEL,
  answers: pipe(
    questions,
    Rec.map(() => ({ type: "noul", noul: YES }) as const),
  ),
});

const requestsFor = ({ snippets, perSnippet }: Plan, questions: number): number => {
  if (perSnippet) {
    return Math.max(ONE, snippets.length);
  }
  return Math.max(ONE, Math.ceil(questions / MAX_QUESTIONS));
};

const contextRefOf = ({ around }: SentSnippet, ref: string): readonly string[] => {
  if (Predicate.isUndefined(around)) {
    return [];
  }
  return [ref];
};

const carriedBy = ({ snippets, perSnippet }: Plan): readonly (readonly string[])[] => {
  if (!perSnippet) {
    return [];
  }
  return Arr.match(snippets, {
    onEmpty: () => [[]],
    onNonEmpty: Arr.map((snippet, index) => [refAt(index), ...contextRefOf(snippet, refAt(index))]),
  });
};

const valueAt = (observations: readonly Observation[], checkpoint: string): unknown =>
  pipe(
    observations,
    Arr.findFirst((observation) => observation.checkpoint === checkpoint),
    Option.map(({ value }) => value),
    Option.getOrUndefined,
  );

/** @hime5 oxlint-plugin-decision.test.wire.snippet-arbitrary */
const snippetArbitrary = record(
  { text: string(), around: string(), located: boolean() },
  { requiredKeys: ["text", "located"] },
);

oracleProperty<Plan, Expected>({
  id: "oxlint-plugin-decision.wire.requests",
  owns: [
    "src/decision/wire.ts#snippetRequestsFor",
    "src/decision/wire.ts#fileRequestsFor",
    "src/decision/wire.ts#mergeResponses",
  ],
  law: {
    statement:
      "Every question of a file is sent once and in its order, next to the snippet and the context it asks about. A request for one snippet holds the questions of that snippet and carries no other snippet or context, a request for a file holds at most 64 questions, and no request is sent that these limits do not need. The merged answers hold the answer to every question.",
    authority: "libs/oxlint-plugin-decision/skills/write-decision-rules/SKILL.md",
    limits: "Up to eighty snippets with one or two questions each.",
  },
  histories: {
    arbitrary: record({
      snippets: array(snippetArbitrary, { maxLength: MOST_SNIPPETS, size: "max" }),
      perSnippet: boolean(),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const asked = pipe(
      plan.snippets,
      Arr.flatMap((snippet, index) =>
        pipe(
          idsAt(snippet, index),
          Arr.map((id) => [id, snippet.text, snippet.around] as const),
        ),
      ),
    );
    return { asked, carried: carriedBy(plan), requests: requestsFor(plan, asked.length) };
  },
  driver: (plan, observe) => {
    const wires = wiresOf(plan);
    observe("asked", pipe(wires, Arr.flatMap(askedIn)));
    observe("requests", wires.length);
    observe("carried", carriedIn(plan, wires));
    const merged = pipe(wires, Arr.map(answersTo), mergeResponses);
    observe("answered", Rec.keys(merged.answers));
  },
  check: (_plan, observations, { asked, carried, requests }) => {
    const ids = pipe(
      asked,
      Arr.map(([id]) => id),
    );
    return (
      differs("asked", "every question once", valueAt(observations, "asked"), asked) ??
      differs("requests", "no needless request", valueAt(observations, "requests"), requests) ??
      differs("carried", "only its own snippet", valueAt(observations, "carried"), carried) ??
      differs("answered", "every answer", valueAt(observations, "answered"), ids) ??
      pass
    );
  },
});
