import type { Context, Location } from "@oxlint/plugins";
import { Array as Arr, Boolean as Bool, Option, Record as Rec, pipe } from "effect";

import {
  isReported,
  OUT_OF_BUDGET,
  optionsError,
  buildRequest,
  refAt,
  failsInCi,
  warnOnce,
} from "#/decision/index.ts";
import type {
  DecideResult,
  DecisionProvider,
  DecisionRequest,
  Match,
  ModelRef,
  ResolvedOptions,
  Verdicts,
} from "#/decision/index.ts";

import { explainerFor } from "./explain.ts";
import type { ExplainPass, Explainer, Outcome, Placed } from "./explain.ts";
import { inputOf, locateMatch, verdictsOf } from "./locate.ts";
import type { Asking, Located } from "./locate.ts";

/**
 * Matches of one file to put to one model, with how to report them and the deadline for answering.
 */
export interface ModelPass {
  readonly contextOf: (match: Match) => Context;
  readonly filename: string;
  readonly options: ResolvedOptions;
  readonly model: ModelRef;
  readonly matches: readonly Match[];
  readonly deadline: number;
}

/** A match whose line could not be narrowed down, with the reason. */
interface Failure {
  readonly match: Match;
  readonly loc: Location;
  readonly reason: string;
}

/** A model's answer to a pass, with what is needed to place and explain each match. */
interface Answered {
  readonly asking: Asking;
  readonly verdicts: Verdicts;
  readonly request: DecisionRequest;
  readonly cached: boolean | undefined;
  readonly explainer: Explainer;
}

/**
 * Digits after the point when scores and cutoffs are shown in a finding.
 * @hime5 oxlint-plugin-decision.report.decimals
 */
const DECIMALS = 2;

/** Tells whether a failure should stop the run, which happens in CI unless the budget ran out. */
const failsHere = (pass: ModelPass, reason: string): boolean =>
  failsInCi(pass.options) && !OUT_OF_BUDGET.test(reason);

/** Handles a model call that failed: stops the run in CI, warns once otherwise. */
const degrade = (pass: ModelPass, reason: string): void => {
  if (failsHere(pass, reason)) {
    throw optionsError(`${reason} (${pass.filename})`);
  }
  warnOnce(reason, `${reason} (${pass.filename})`);
};

/** Reports a match that could not be placed, as a finding in CI and as a warning elsewhere. */
const reportFailure = (pass: ModelPass, failure: Failure): void => {
  if (failsHere(pass, failure.reason)) {
    pass.contextOf(failure.match).report({
      loc: failure.loc,
      messageId: "unlocated",
      data: { id: failure.match.rule.id, reason: failure.reason },
    });
    return;
  }
  warnOnce(failure.reason, `${failure.reason} (${pass.filename})`);
};

/** Places a match, skipping further questions once an earlier match of the pass failed. */
const locate = (
  answered: Answered,
  match: Match,
  { ref, failed }: { readonly ref: string; readonly failed: boolean },
): Located => {
  if (failed) {
    return { loc: match.loc, failure: Option.none() };
  }
  return locateMatch(answered.asking, match, { ...answered, ref });
};

/** Gathers what the model said about one match and whether it is reported. */
const outcomeOf = (answered: Answered, match: Match, ref: string): Outcome => {
  const verdict = Option.fromUndefinedOr(answered.verdicts.results[ref]);
  return {
    served: `${answered.asking.model.provider.name}/${answered.verdicts.model}`,
    cached: answered.cached,
    answers: answered.verdicts.answers,
    verdict,
    reported: Option.exists(verdict, (found) => isReported(match.rule, found)),
  };
};

/**
 * Reports one match when its verdict passes the cutoff, and gives the reason if placing it failed.
 */
const reportMatch = (
  pass: ModelPass,
  answered: Answered,
  { match, ref, failed }: { readonly match: Match; readonly ref: string; readonly failed: boolean },
): Option.Option<string> => {
  const outcome = outcomeOf(answered, match, ref);
  const { verdict } = outcome;
  if (!outcome.reported || Option.isNone(verdict)) {
    answered.explainer.outcome(match, { ref, loc: match.loc }, outcome);
    return Option.none();
  }
  const located = locate(answered, match, { ref, failed });
  const at: Placed = { ref, loc: located.loc };
  answered.explainer.outcome(match, at, outcome);
  pass.contextOf(match).report({
    loc: located.loc,
    messageId: "yes",
    data: {
      id: match.rule.id,
      model: `${pass.model.provider.name}/${answered.verdicts.model}`,
      answer: verdict.value.answer,
      score: verdict.value.probability.toFixed(DECIMALS),
      cutoff: match.rule.cutoff.toFixed(DECIMALS),
      question: match.rule.message ?? match.rule.question,
    },
  });
  return located.failure;
};

/** Reports every match of a pass and keeps the first failure to place one. */
const reportMatches = (pass: ModelPass, answered: Answered): Option.Option<Failure> => {
  let failure: Option.Option<Failure> = Option.none();
  for (const [index, match] of pass.matches.entries()) {
    const located = reportMatch(pass, answered, {
      match,
      ref: refAt(index),
      failed: Option.isSome(failure),
    });
    failure = Option.orElse(failure, () =>
      located.pipe(Option.map((reason) => ({ match, loc: match.loc, reason }))),
    );
  }
  return failure;
};

/** Collects what the explain output shows about one pass. */
const explainPassOf = (
  pass: ModelPass,
  { request, durationMs }: Pick<ExplainPass, "request" | "durationMs">,
): ExplainPass => ({
  setting: pass.options.explain,
  cwd: Option.match(Arr.head(pass.matches), {
    onNone: () => "",
    onSome: (match) => pass.contextOf(match).cwd,
  }),
  filename: pass.filename,
  model: pass.model.id,
  request,
  durationMs,
});

/** A pass ready to send: the model, the deadline and the request built from its matches. */
interface Prepared {
  readonly pass: ModelPass;
  readonly asking: Asking;
  readonly request: DecisionRequest;
}

/** Builds the request a pass sends to its model. */
const prepare = (pass: ModelPass): Prepared => ({
  pass,
  asking: { model: pass.model, deadline: pass.deadline },
  request: buildRequest(pass.model.model, pass.matches),
});

/** Reports the findings of one pass from its model's answer, or handles the failure. */
const reportAnswer = (
  { pass, asking, request }: Prepared,
  { decided, durationMs }: { readonly decided: DecideResult; readonly durationMs: number },
): void => {
  const explainer = explainerFor(explainPassOf(pass, { request, durationMs }));
  const result = verdictsOf(decided, request);
  if (!result.ok) {
    explainer.failure(pass.matches, result.reason);
    degrade(pass, result.reason);
    return;
  }
  Option.map(reportMatches(pass, { ...result, asking, request, explainer }), (failure) => {
    reportFailure(pass, failure);
  });
};

/** Sends every prepared request of one provider in a single batch. */
const decideWith = (
  provider: DecisionProvider,
  prepared: readonly Prepared[],
): readonly DecideResult[] => {
  const inputs = pipe(
    prepared,
    Arr.map(({ asking, request }) => inputOf(asking, request)),
  );
  return provider.decideAll(inputs);
};

/**
 * Asks one provider every request at once and reports each answer, failing all when the count of
 * answers is wrong.
 */
const reportProvider = (prepared: Arr.NonEmptyReadonlyArray<Prepared>): void => {
  const { provider } = Arr.headNonEmpty(prepared).pass.model;
  const started = performance.now();
  const results = decideWith(provider, prepared);
  const durationMs = Math.round(performance.now() - started);
  const answers = Bool.match(results.length === prepared.length, {
    onTrue: () => results,
    onFalse: () =>
      pipe(
        prepared,
        Arr.map((): DecideResult => ({
          ok: false,
          reason: `provider ${provider.name} returned ${String(results.length)} results for ${String(prepared.length)} requests`,
        })),
      ),
  });
  for (const [one, decided] of Arr.zip(prepared, answers)) {
    reportAnswer(one, { decided, durationMs });
  }
};

/** Asks every model its questions, grouped by provider so each provider is called once. */
export const reportModels = (passes: readonly ModelPass[]): void => {
  const byProvider = Arr.groupBy(
    pipe(
      passes,
      Arr.map((pass) => prepare(pass)),
    ),
    ({ pass }) => pass.model.provider.name,
  );
  for (const prepared of Rec.values(byProvider)) {
    reportProvider(prepared);
  }
};
