import type { Location } from "@oxlint/plugins";
import { reasonOf } from "@r_masseater/quinvaro/cause";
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

/** @hime5 oxlint-plugin-decision.locate.data-first-arity-3 */
const DATA_FIRST_ARITY_3 = 3;

/** @hime5 oxlint-plugin-decision.locate.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 oxlint-plugin-decision.locate.verdict-result */
export type VerdictResult =
  | { readonly ok: true; readonly verdicts: Verdicts; readonly cached: boolean | undefined }
  | { readonly ok: false; readonly reason: string };

/** @hime5 oxlint-plugin-decision.locate.located */
export interface Located {
  readonly loc: Location;
  readonly failure: Option.Option<string>;
}

/** @hime5 oxlint-plugin-decision.locate.asking */
export interface Asking {
  readonly model: ModelRef;
  readonly deadline: number;
}

/** @hime5 oxlint-plugin-decision.locate.refinement */
interface Refinement {
  readonly asking: Asking;
  readonly match: Match & LocatedMatch;
  readonly ref: string;
  readonly state: DecisionRequest["state"];
}

/** @hime5 oxlint-plugin-decision.locate.minimum-timeout-ms */
const MINIMUM_TIMEOUT_MS = 1;

const remainingMs = (deadline: number): number => Math.max(MINIMUM_TIMEOUT_MS, deadline - nowMs());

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
    (cause) => ({ ok: false, reason: reasonOf(cause) }),
  );
});

export const inputOf: {
  (request: DecisionRequest): (asking: Asking) => DecideInput;
  (asking: Asking, request: DecisionRequest): DecideInput;
} = Fn.dual(DATA_FIRST_ARITY, (asking: Asking, request: DecisionRequest): DecideInput => ({
  request,
  timeoutMs: remainingMs(asking.deadline),
}));

const fetchVerdicts = (asking: Asking, request: DecisionRequest): VerdictResult =>
  verdictsOf(asking.model.provider.decide(inputOf(asking, request)), request);

const isRange = (location: Option.Option<LineRange>): location is Option.Some<LineRange> =>
  Option.exists(location, ({ start, end }) => start !== end);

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

/** @hime5 oxlint-plugin-decision.locate.locate-input */
export interface LocateInput {
  readonly ref: string;
  readonly verdicts: Verdicts;
  readonly request: DecisionRequest;
}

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
