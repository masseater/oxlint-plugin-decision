import { Array as Arr, Record as Rec, pipe } from "effect";

import type { noAnswerReason, probabilitiesOf } from "#/ask/index.ts";

/** @hime5 oxlint-plugin-decision.settled.saved-answer */
interface SavedAnswer {
  readonly model: string;
  readonly answer: Parameters<typeof probabilitiesOf>[0];
}

/** @hime5 oxlint-plugin-decision.settled.answered */
interface Answered extends SavedAnswer {
  readonly kind: "answered";
  readonly cached: boolean;
}

type NoAnswer = Parameters<typeof noAnswerReason>[0];

/** @hime5 oxlint-plugin-decision.settled.settled-by-key */
export type SettledByKey = Readonly<Record<string, Answered | NoAnswer>>;

export const savedOnes = (saved: Readonly<Record<string, SavedAnswer>>): SettledByKey =>
  pipe(
    saved,
    Rec.map(({ model, answer }): Answered => ({ kind: "answered", model, answer, cached: true })),
  );

export const unanswered = (
  asks: readonly { readonly key: string }[],
  noAnswer: NoAnswer,
): SettledByKey =>
  pipe(
    asks,
    Arr.map(({ key }): readonly [string, NoAnswer] => [key, noAnswer]),
    Rec.fromEntries,
  );
