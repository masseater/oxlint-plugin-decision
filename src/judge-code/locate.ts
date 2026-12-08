import type { Location } from "@oxlint/plugins";
import { Effect, Option, Function as Fn } from "effect";

import {
  EVERY_LINE,
  locates,
  locationCandidates,
  locationOfLine,
  locationQuestion,
  selectedLocation,
  locationRefOf,
  parseVerdicts,
  messageOf,
  nowMs,
  runOrElse,
} from "#/decision/index.ts";
import type {
  LocatedMatch,
  DecideInput,
  DecideResult,
  DecisionRequest,
  LineRange,
  Match,
  ModelRef,
  Verdicts,
} from "#/decision/index.ts";

/**
 * Argument count at which the three-argument locating function is called data first rather than
 * curried.
 * @hime5 oxlint-plugin-decision.locate.data-first-arity-3
 */
const DATA_FIRST_ARITY_3 = 3;

/**
 * Argument count at which the two-argument helpers are called data first rather than curried.
 * @hime5 oxlint-plugin-decision.locate.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** Verdicts read from a model answer, or why none could be read. */
export type VerdictResult =
  | { readonly ok: true; readonly verdicts: Verdicts; readonly cached: boolean | undefined }
  | { readonly ok: false; readonly reason: string };

/** Where a finding is reported, and why narrowing it down failed if it did. */
export interface Located {
  readonly loc: Location;
  readonly failure: Option.Option<string>;
}

/** The model to ask and the time by which every question to it must be answered. */
export interface Asking {
  readonly model: ModelRef;
  readonly deadline: number;
}

/**
 * What a follow-up question about a finding's line needs: the model, the match, its reference and
 * the request state.
 */
interface Refinement {
  readonly asking: Asking;
  readonly match: Match & LocatedMatch;
  readonly ref: string;
  readonly state: DecisionRequest["state"];
}

/**
 * Smallest timeout a request is given, so a request sent after the deadline still gets a positive
 * one.
 * @hime5 oxlint-plugin-decision.locate.minimum-timeout-ms
 */
const MINIMUM_TIMEOUT_MS = 1;

/** Time left until the deadline, never below the minimum timeout. */
const remainingMs = (deadline: number): number => Math.max(MINIMUM_TIMEOUT_MS, deadline - nowMs());

/**
 * Reads the verdicts of a provider answer for a request, turning an unreadable answer into a
 * failure reason.
 */
export const verdictsOf: {
  (request: DecisionRequest): (result: DecideResult) => VerdictResult;
  (result: DecideResult, request: DecisionRequest): VerdictResult;
} = Fn.dual(DATA_FIRST_ARITY, (result: DecideResult, request: DecisionRequest): VerdictResult => {
  if (!result.ok) {
    return result;
  }
  return runOrElse(
    Effect.sync((): VerdictResult => ({
      ok: true,
      verdicts: parseVerdicts(result.response, request),
      cached: result.cached,
    })),
    (cause) => ({ ok: false, reason: messageOf(cause) }),
  );
});

/** Builds the provider input for a request with the time left before the deadline. */
export const inputOf: {
  (request: DecisionRequest): (asking: Asking) => DecideInput;
  (asking: Asking, request: DecisionRequest): DecideInput;
} = Fn.dual(DATA_FIRST_ARITY, (asking: Asking, request: DecisionRequest): DecideInput => ({
  request,
  timeoutMs: remainingMs(asking.deadline),
}));

/** Asks the model a request and reads its verdicts. */
const fetchVerdicts = (asking: Asking, request: DecisionRequest): VerdictResult =>
  verdictsOf(asking.model.provider.decide(inputOf(asking, request)), request);

/** Tells whether a selected location still spans more than one line and needs another question. */
const isRange = (location: Option.Option<LineRange>): location is Option.Some<LineRange> =>
  Option.exists(location, ({ start, end }) => start !== end);

/** Asks the model which line of a range the finding is on and gives the narrower range it chose. */
const refineOnce = (
  { asking, match, ref, state }: Refinement,
  within: LineRange,
): VerdictResult & { readonly next?: Option.Option<LineRange> } => {
  const questionId = locationRefOf(ref);
  const candidates = locationCandidates(match.snippet, within);
  const refined = fetchVerdicts(asking, {
    model: asking.model.model,
    state,
    questions: { [questionId]: locationQuestion(match, ref, candidates) },
  });
  if (!refined.ok) {
    return refined;
  }
  return {
    ...refined,
    next: selectedLocation(
      refined.verdicts.answers[questionId],
      candidates,
      match.rule.location.cutoff,
    ),
  };
};

/**
 * Keeps asking the model until the finding is on one line, falling back to the match location when
 * a question fails.
 */
const refine = (refinement: Refinement, first: Option.Option<LineRange>): Located => {
  let location = first;
  while (isRange(location)) {
    const step = refineOnce(refinement, location.value);
    if (!step.ok) {
      return { loc: refinement.match.loc, failure: Option.some(step.reason) };
    }
    location = step.next ?? Option.none();
  }
  return {
    loc: Option.match(location, {
      onNone: () => refinement.match.loc,
      onSome: ({ start }) => locationOfLine(refinement.match.snippet, start),
    }),
    failure: Option.none(),
  };
};

/** The reference, verdicts and request that place one match. */
export interface LocateInput {
  readonly ref: string;
  readonly verdicts: Verdicts;
  readonly request: DecisionRequest;
}

/**
 * Finds the line a reported match points to, asking the model again for rules that locate their
 * finding.
 */
export const locateMatch: {
  (match: Match, input: LocateInput): (asking: Asking) => Located;
  (asking: Asking, match: Match, input: LocateInput): Located;
} = Fn.dual(
  DATA_FIRST_ARITY_3,
  (asking: Asking, match: Match, { ref, verdicts, request }: LocateInput): Located => {
    if (!locates(match)) {
      return { loc: match.loc, failure: Option.none() };
    }
    const first = selectedLocation(
      verdicts.answers[locationRefOf(ref)],
      locationCandidates(match.snippet, EVERY_LINE),
      match.rule.location.cutoff,
    );
    return refine({ asking, match, ref, state: request.state }, first);
  },
);
