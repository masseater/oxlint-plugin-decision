import { Array as Arr, Function as Fn, Option, pipe } from "effect";

import {
  ALONE,
  EVERY_LINE,
  lineAsk,
  locates,
  locationCandidates,
  questionAt,
  verdictAsk,
  verdictOf,
} from "#/decision/index.ts";
import type { Ask, Match, ModelRef, Settled, Verdict } from "#/decision/index.ts";
import { settleAsks } from "#/settle-asks/index.ts";
import type { Asking } from "#/settle-asks/index.ts";

/** @hime5 oxlint-plugin-decision.judge-matches.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 oxlint-plugin-decision.judge-matches.model-pass */
export interface ModelPass {
  readonly model: ModelRef;
  readonly matches: readonly Match[];
}

/** @hime5 oxlint-plugin-decision.judge-matches.asked */
export interface AskedAbout {
  readonly ask: Ask;
  readonly settled: Settled;
}

/** @hime5 oxlint-plugin-decision.judge-matches.judged */
export interface Judged {
  readonly model: ModelRef;
  readonly match: Match;
  readonly index: number;
  readonly verdict: AskedAbout;
  readonly line: Option.Option<AskedAbout>;
}

const lineAskOf = (match: Match): Option.Option<Ask> =>
  Option.liftPredicate(match, locates).pipe(
    Option.map((located) => lineAsk(located, locationCandidates(located.snippet, EVERY_LINE))),
  );

/** @hime5 oxlint-plugin-decision.judge-matches.match-asks */
interface MatchAsks {
  readonly match: Match;
  readonly index: number;
  readonly verdict: Ask;
  readonly line: Option.Option<Ask>;
}

const asksOf = (match: Match, index: number): MatchAsks => ({
  match,
  index,
  verdict: verdictAsk(match),
  line: lineAskOf(match),
});

const flatAsks = (matches: readonly MatchAsks[]): readonly Ask[] =>
  pipe(
    matches,
    Arr.flatMap(({ verdict, line }) => [verdict, ...Option.toArray(line)]),
  );

const judgedIn = (
  model: ModelRef,
  matches: readonly MatchAsks[],
  settled: readonly Settled[],
): readonly Judged[] => {
  const answers = settled.values();
  const about = (ask: Ask): AskedAbout => ({
    ask,
    settled: answers.next().value ?? { ok: false, reason: "the worker gave no answer" },
  });
  return pipe(
    matches,
    Arr.map(({ match, index, verdict, line }) => ({
      model,
      match,
      index,
      verdict: about(verdict),
      line: pipe(line, Option.map(about)),
    })),
  );
};

export const judgeMatches: {
  (passes: readonly ModelPass[]): (asking: Asking) => readonly Judged[];
  (asking: Asking, passes: readonly ModelPass[]): readonly Judged[];
} = Fn.dual(DATA_FIRST_ARITY, (asking: Asking, passes: readonly ModelPass[]): readonly Judged[] => {
  const prepared = pipe(
    passes,
    Arr.map(({ model, matches }) => ({ model, matches: pipe(matches, Arr.map(asksOf)) })),
  );
  const settled = settleAsks(
    asking,
    pipe(
      prepared,
      Arr.map(({ model, matches }) => ({ model, asks: flatAsks(matches) })),
    ),
  );
  return pipe(
    Arr.zip(prepared, settled),
    Arr.flatMap(([{ model, matches }, answers]) => judgedIn(model, matches, answers)),
  );
});

export const verdictIn = ({ ask, settled }: AskedAbout): Option.Option<Verdict> => {
  if (settled.ok) {
    return verdictOf(questionAt(ask, ALONE), settled.answer);
  }
  return Option.none();
};
