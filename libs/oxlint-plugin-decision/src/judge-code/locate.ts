import type { Location } from "@oxlint/plugins";
import { Array as Arr, Function as Fn, Option, pipe } from "effect";

import {
  lineAsk,
  locates,
  locationCandidates,
  locationOfLine,
  selectedLocation,
} from "#/decision/index.ts";
import type { LineRange, LocatedMatch, Match, ModelRef, Settled } from "#/decision/index.ts";
import { settleAsks } from "#/settle-asks/index.ts";
import type { Asking } from "#/settle-asks/index.ts";

import type { AskedAbout, Judged } from "./judge-matches.ts";

/** @hime5 oxlint-plugin-decision.locate.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 oxlint-plugin-decision.locate.located */
export interface Located {
  readonly loc: Location;
  readonly failure: Option.Option<string>;
}

/** @hime5 oxlint-plugin-decision.locate.refinement */
interface Refinement {
  readonly asking: Asking;
  readonly model: ModelRef;
  readonly match: Match & LocatedMatch;
}

/** @hime5 oxlint-plugin-decision.locate.step */
type Step =
  | { readonly ok: true; readonly lines: Option.Option<LineRange> }
  | { readonly ok: false; readonly reason: string };

const stepOf = (
  { match }: Refinement,
  settled: Settled,
  candidates: Readonly<Record<string, LineRange>>,
): Step => {
  if (!settled.ok) {
    return settled;
  }
  const { cutoff } = match.rule.location;
  return { ok: true, lines: selectedLocation(settled.answer, candidates, cutoff) };
};

const firstStep = (refinement: Refinement, { ask, settled }: AskedAbout): Step => {
  if (ask.about.kind === "line") {
    return stepOf(refinement, settled, ask.about.candidates);
  }
  return { ok: true, lines: Option.none() };
};

const nextStep = (refinement: Refinement, within: LineRange): Step => {
  const { asking, model, match } = refinement;
  const candidates = locationCandidates(match.snippet, within);
  const settled = settleAsks(asking, [{ model, asks: [lineAsk(match, candidates)] }]);
  return pipe(
    Arr.flatten(settled),
    Arr.head,
    Option.match({
      onNone: (): Step => ({ ok: true, lines: Option.none() }),
      onSome: (answered) => stepOf(refinement, answered, candidates),
    }),
  );
};

const isRange = (step: Step): step is { ok: true; lines: Option.Some<LineRange> } =>
  step.ok && Option.exists(step.lines, ({ start, end }) => start !== end);

const refine = (refinement: Refinement, first: Step): Located => {
  const { match } = refinement;
  let step = first;
  while (isRange(step)) {
    step = nextStep(refinement, step.lines.value);
  }
  if (!step.ok) {
    return { loc: match.loc, failure: Option.some(step.reason) };
  }
  const loc = Option.match(step.lines, {
    onNone: () => match.loc,
    onSome: ({ start }) => locationOfLine(match.snippet, start),
  });
  return { loc, failure: Option.none() };
};

export const locateMatch: {
  (judged: Judged): (asking: Asking) => Located;
  (asking: Asking, judged: Judged): Located;
} = Fn.dual(DATA_FIRST_ARITY, (asking: Asking, { model, match, line }: Judged): Located => {
  if (!locates(match) || Option.isNone(line)) {
    return { loc: match.loc, failure: Option.none() };
  }
  const refinement: Refinement = { asking, model, match };
  return refine(refinement, firstStep(refinement, line.value));
});
