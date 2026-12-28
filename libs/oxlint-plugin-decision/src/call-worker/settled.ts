import { Array as Arr, Record as Rec, pipe } from "effect";

import type { noAnswerReason } from "#/ask/index.ts";
import type { readSaved } from "#/saved-answers/index.ts";

type SavedAnswers = ReturnType<typeof readSaved>;

/** @hime5 oxlint-plugin-decision.settled.answered */
interface Answered extends Pick<SavedAnswers[string], "answer" | "model"> {
  readonly kind: "answered";
  readonly cached: boolean;
}

type NoAnswer = Parameters<typeof noAnswerReason>[0];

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
