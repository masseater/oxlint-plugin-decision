import { Array as Arr, Record as Rec, pipe } from "effect";

import type { NoAnswer } from "#/ask/index.ts";
import type { SavedAnswers } from "#/saved-answers/index.ts";

/** @hime5 oxlint-plugin-decision.settled.answered */
interface Answered extends Pick<SavedAnswers[string], "answer" | "model"> {
  readonly kind: "answered";
  readonly cached: boolean;
}

/** @hime5 oxlint-plugin-decision.settled.settled-by-key */
export type SettledByKey = Readonly<Record<string, Answered | NoAnswer>>;

export const savedOnes = (saved: SavedAnswers): SettledByKey =>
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
