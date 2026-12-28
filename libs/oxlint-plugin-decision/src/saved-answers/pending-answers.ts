import { Option, Record as Rec } from "effect";

import type { SavedAnswers } from "./database.ts";

type SavedAnswer = SavedAnswers[string];

/** @hime5 oxlint-plugin-decision.pending-answers.nothing */
const NOTHING = 0;

/** @hime5 oxlint-plugin-decision.pending-answers.settled-asks */
export interface SettledAsks {
  readonly answers: SavedAnswers;
  readonly done: readonly string[];
}

/** @hime5 oxlint-plugin-decision.pending-answers.pending */
export interface Pending {
  readonly answers: readonly (readonly [key: string, answer: SavedAnswer])[];
  readonly done: readonly string[];
}

/** @hime5 oxlint-plugin-decision.pending-answers.pending-answers */
export interface PendingAnswers {
  readonly isEmpty: () => boolean;
  readonly add: (settled: SettledAsks) => void;
  readonly answerFor: (key: string) => Option.Option<SavedAnswer>;
  readonly all: () => Pending;
  readonly remove: (written: Pending) => void;
}

export const makePendingAnswers = (): PendingAnswers => {
  const answers = new Map<string, SavedAnswer>();
  const done = new Set<string>();
  return {
    isEmpty: (): boolean => done.size === NOTHING,
    add: (settled): void => {
      for (const [key, answer] of Rec.toEntries(settled.answers)) {
        answers.set(key, answer);
      }
      for (const key of settled.done) {
        done.add(key);
      }
    },
    answerFor: (key): Option.Option<SavedAnswer> => Option.fromUndefinedOr(answers.get(key)),
    all: (): Pending => ({ answers: [...answers], done: [...done] }),
    remove: (written): void => {
      for (const [key, answer] of written.answers) {
        if (answers.get(key) === answer) {
          answers.delete(key);
        }
      }
      for (const key of written.done) {
        done.delete(key);
      }
    },
  };
};
