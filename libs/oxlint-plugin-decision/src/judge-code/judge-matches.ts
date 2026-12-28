import { Array as Arr, pipe } from "effect";

import type { Ask, NoAnswer } from "#/ask/index.ts";
import type { startAsking } from "#/settle-asks/index.ts";

import { verdictAsk } from "./asks.ts";
import type { Match, ModelRef } from "./match.ts";

export type Asking = ReturnType<typeof startAsking>;

export type Settled = ReturnType<Asking["settle"]>[number][number];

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
  readonly kind: "unanswered";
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
  readonly index: number;
  readonly verdictAsk: SettledAsk;
  readonly outcome: Passed | Unanswered | Violated;
}

/** @hime5 oxlint-plugin-decision.judge-matches.violation */
export interface Violation extends Judged {
  readonly outcome: Violated;
}

const outcomeOf = (
  { provider }: ModelRef,
  { rule }: Match,
  settled: Settled,
): Judged["outcome"] => {
  if (settled.kind !== "answered") {
    return { kind: "unanswered", noAnswer: settled };
  }
  const { answer, model } = settled;
  if (answer.type !== "noul") {
    const cause = { kind: "invalid-answer", model } as const;
    return { kind: "unanswered", noAnswer: { kind: "failed", cause } };
  }
  const verdict = { yes: answer.noul, served: `${provider.name}/${model}` };
  if (verdict.yes >= rule.cutoff) {
    return { kind: "violated", ...verdict };
  }
  return { kind: "passed", ...verdict };
};

export const judgeMatches = (
  asking: Asking,
  models: readonly ModelMatches[],
): readonly Judged[] => {
  const asked = pipe(
    models,
    Arr.map(({ model, matches }) => ({ model, asks: pipe(matches, Arr.map(verdictAsk)) })),
  );
  const settled = asking.settle(asked);
  return pipe(
    Arr.zip(models, Arr.zip(asked, settled)),
    Arr.flatMap(([{ model, matches }, [{ asks }, answers]]) =>
      pipe(
        Arr.zip(matches, Arr.zip(asks, answers)),
        Arr.map(([match, [ask, one]], index) => ({
          model,
          match,
          index,
          verdictAsk: { ask, settled: one },
          outcome: outcomeOf(model, match, one),
        })),
      ),
    ),
  );
};
