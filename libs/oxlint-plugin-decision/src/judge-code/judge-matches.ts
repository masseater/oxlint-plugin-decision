import { Array as Arr, Boolean as Bool, Effect, pipe } from "effect";

import { isTooLong } from "#/ask/index.ts";
import type { Ask, NoAnswer } from "#/ask/index.ts";

import { verdictAsk } from "./asks.ts";
import type { Match, ModelRef } from "./match.ts";
import type { startAsking } from "./settle-asks/index.ts";

export type Asking = ReturnType<typeof startAsking>;

/** @hime5 oxlint-plugin-decision.judge-code.judge-matches.settled */
export type Settled = Effect.Success<ReturnType<Asking["settle"]>>[number][number];

/** @hime5 oxlint-plugin-decision.judge-matches.model-matches */
export interface ModelMatches {
  readonly model: ModelRef;
  readonly matches: readonly Match[];
}

/** @hime5 oxlint-plugin-decision.judge-matches.settled-ask */
export interface SettledAsk {
  readonly ask: Ask;
  readonly settled: Settled;
}

/** @hime5 oxlint-plugin-decision.judge-matches.unanswered */
interface Unanswered {
  readonly kind: "unanswered" | "unreadable";
  readonly noAnswer: NoAnswer;
}

/** @hime5 oxlint-plugin-decision.judge-matches.verdict */
interface Verdict {
  readonly yes: number;
  readonly served: string;
}

/** @hime5 oxlint-plugin-decision.judge-matches.passed */
interface Passed extends Verdict {
  readonly kind: "passed";
}

/** @hime5 oxlint-plugin-decision.judge-matches.violated */
interface Violated extends Verdict {
  readonly kind: "violated";
}

/** @hime5 oxlint-plugin-decision.judge-matches.judged */
export interface Judged {
  readonly model: ModelRef;
  readonly match: Match;
  readonly verdictAsk: SettledAsk;
  readonly outcome: Passed | Unanswered | Violated;
}

/** @hime5 oxlint-plugin-decision.judge-matches.violation */
export interface Violation extends Judged {
  readonly outcome: Violated;
}

const unansweredBy = (noAnswer: NoAnswer): Unanswered => ({
  kind: Bool.match(isTooLong(noAnswer), {
    onTrue: () => "unreadable",
    onFalse: () => "unanswered",
  }),
  noAnswer,
});

const outcomeOf = (
  { provider }: ModelRef,
  { rule }: Match,
  settled: Settled,
): Judged["outcome"] => {
  if (settled.kind !== "answered") {
    return unansweredBy(settled);
  }
  const { answer, model } = settled;
  if (answer.type !== "noul") {
    return unansweredBy({ kind: "failed", cause: { kind: "invalid-answer" } });
  }
  const verdict = { yes: answer.noul, served: `${provider.name}/${model}` };
  if (verdict.yes >= rule.cutoff) {
    return { kind: "violated", ...verdict };
  }
  return { kind: "passed", ...verdict };
};

export const judgeMatches: (
  asking: Asking,
  models: readonly ModelMatches[],
) => Effect.Effect<readonly Judged[]> = Effect.fn(function* judgeMatches(asking, models) {
  const asked = pipe(
    models,
    Arr.map(({ model, matches }) => ({ model, asks: pipe(matches, Arr.map(verdictAsk)) })),
  );
  const settled = yield* asking.settle(asked);
  return pipe(
    Arr.zip(models, Arr.zip(asked, settled)),
    Arr.flatMap(([{ model, matches }, [{ asks }, answers]]) =>
      pipe(
        Arr.zip(matches, Arr.zip(asks, answers)),
        Arr.map(([match, [ask, one]]) => ({
          model,
          match,
          verdictAsk: { ask, settled: one },
          outcome: outcomeOf(model, match, one),
        })),
      ),
    ),
  );
});
