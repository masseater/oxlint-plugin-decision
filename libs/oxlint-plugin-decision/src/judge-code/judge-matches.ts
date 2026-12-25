import { Array as Arr, Function as Fn, Option, pipe } from "effect";

import { verdictAsk } from "#/decision/index.ts";
import type { Ask, Match, ModelRef, Settled } from "#/decision/index.ts";
import { noulOf } from "#/read-answer.ts";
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

/** @hime5 oxlint-plugin-decision.judge-matches.unanswered */
interface Unanswered {
  readonly kind: "unanswered";
  readonly reason: string;
}

/** @hime5 oxlint-plugin-decision.judge-matches.passed */
interface Passed {
  readonly kind: "passed";
  readonly yes: number;
  readonly served: string;
}

/** @hime5 oxlint-plugin-decision.judge-matches.violated */
interface Violated {
  readonly kind: "violated";
  readonly yes: number;
  readonly served: string;
}

/** @hime5 oxlint-plugin-decision.judge-matches.outcome */
type Outcome = Passed | Unanswered | Violated;

/** @hime5 oxlint-plugin-decision.judge-matches.judged */
export interface Judged {
  readonly model: ModelRef;
  readonly match: Match;
  readonly index: number;
  readonly verdict: AskedAbout;
  readonly outcome: Outcome;
}

/** @hime5 oxlint-plugin-decision.judge-matches.violation */
export interface Violation extends Judged {
  readonly outcome: Violated;
}

const outcomeOf = ({ provider }: ModelRef, { rule }: Match, settled: Settled): Outcome => {
  if (!settled.ok) {
    return { kind: "unanswered", reason: settled.reason };
  }
  const { answer, model } = settled;
  return Option.match(noulOf(answer), {
    onNone: (): Outcome => ({ kind: "unanswered", reason: `${model} gave no valid answer` }),
    onSome: ({ noul }): Outcome => {
      const served = `${provider.name}/${model}`;
      if (noul >= rule.cutoff) {
        return { kind: "violated", yes: noul, served };
      }
      return { kind: "passed", yes: noul, served };
    },
  });
};

export const judgeMatches: {
  (passes: readonly ModelPass[]): (asking: Asking) => readonly Judged[];
  (asking: Asking, passes: readonly ModelPass[]): readonly Judged[];
} = Fn.dual(DATA_FIRST_ARITY, (asking: Asking, passes: readonly ModelPass[]): readonly Judged[] => {
  const prepared = pipe(
    passes,
    Arr.map(({ model, matches }) => ({
      model,
      matches,
      asks: pipe(matches, Arr.map(verdictAsk)),
    })),
  );
  return pipe(
    Arr.zip(prepared, settleAsks(asking, prepared)),
    Arr.flatMap(([{ model, matches, asks }, answers]) =>
      pipe(
        Arr.zip(matches, Arr.zip(asks, answers)),
        Arr.map(([match, [ask, settled]], index) => ({
          model,
          match,
          index,
          verdict: { ask, settled },
          outcome: outcomeOf(model, match, settled),
        })),
      ),
    ),
  );
});
