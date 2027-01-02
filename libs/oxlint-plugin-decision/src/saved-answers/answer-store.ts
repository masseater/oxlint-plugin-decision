import {
  Array as Arr,
  Context,
  Effect,
  Layer,
  Option,
  Queue,
  Random,
  Record as Rec,
  pipe,
} from "effect";

import type { KeyedAsk } from "#/ask/index.ts";
import { Troubles } from "#/troubles.ts";

import { claim, ownerOf, saveAnswers } from "./claims.ts";
import type { Claimed } from "./claims.ts";
import { savedFor } from "./database.ts";
import type { SavedAnswers } from "./database.ts";
import { makePendingAnswers } from "./pending-answers.ts";
import type { Pending, PendingAnswers, SettledAsks } from "./pending-answers.ts";
import { closeShelf, makeShelf, wakeShelf, withShelf } from "./shelf.ts";
import type { Shelf, StoreServices, Used, Work } from "./shelf.ts";

/** @hime5 oxlint-plugin-decision.answer-store.longest-wait-ms */
const LONGEST_WAIT_MS = 1000;

/** @hime5 oxlint-plugin-decision.answer-store.share-of-hold */
const SHARE_OF_HOLD = 0.25;

/** @hime5 oxlint-plugin-decision.answer-store.look-request */
interface LookRequest {
  readonly cwd: string;
  readonly asks: readonly KeyedAsk[];
}

/** @hime5 oxlint-plugin-decision.answer-store.claim-request */
interface ClaimRequest extends LookRequest {
  readonly holdMs: number;
}

/** @hime5 oxlint-plugin-decision.answer-store.save-request */
interface SaveRequest extends SettledAsks {
  readonly cwd: string;
}

/** @hime5 oxlint-plugin-decision.answer-store.folder-answers */
interface FolderAnswers {
  readonly shelf: Shelf;
  readonly pending: PendingAnswers;
}

/** @hime5 oxlint-plugin-decision.answer-store.keeper */
interface Keeper {
  readonly owner: string;
  readonly answersAt: (cwd: string) => FolderAnswers;
  readonly folders: () => readonly FolderAnswers[];
}

const makeKeeper = (owner: string): Keeper => {
  const folders = new Map<string, FolderAnswers>();
  return {
    owner,
    answersAt: (cwd): FolderAnswers =>
      folders.getOrInsertComputed(cwd, () => ({
        shelf: makeShelf(cwd),
        pending: makePendingAnswers(),
      })),
    folders: (): readonly FolderAnswers[] => [...folders.values()],
  };
};

const noted = <Value>(used: Used<Value>): Effect.Effect<Option.Option<Value>, never, Troubles> => {
  if (used.kind === "done") {
    return Effect.succeedSome(used.value);
  }
  if (used.kind === "resting") {
    return Effect.succeedNone;
  }
  return Troubles.pipe(
    Effect.flatMap(({ add }) => add(used.trouble)),
    Effect.as(Option.none()),
  );
};

const writingAll =
  <Value>(pending: PendingAnswers, workWith: (all: Pending) => Work<Value>): Work<Value> =>
  (sql) =>
    Effect.suspend(() => {
      const all = pending.all();
      return Effect.tap(workWith(all)(sql), () =>
        Effect.sync(() => {
          pending.remove(all);
        }),
      );
    });

const answersIn = (pending: PendingAnswers, asks: readonly KeyedAsk[]): SavedAnswers =>
  pipe(
    asks,
    Arr.map(({ key }) => Option.map(pending.answerFor(key), (answer) => [key, answer] as const)),
    Arr.getSomes,
    Rec.fromEntries,
  );

const missingIn = (saved: SavedAnswers, asks: readonly KeyedAsk[]): readonly KeyedAsk[] =>
  pipe(
    asks,
    Arr.filter(({ key }) => !Rec.has(saved, key)),
  );

const withoutShelf = (pending: PendingAnswers, asks: readonly KeyedAsk[]): Claimed => {
  const saved = answersIn(pending, asks);
  return { saved, mine: missingIn(saved, asks), others: [] };
};

const claimIn =
  ({ owner, answersAt }: Keeper) =>
  ({ cwd, asks, holdMs }: ClaimRequest): Effect.Effect<Claimed, never, StoreServices | Troubles> =>
    Effect.suspend(() => {
      const { shelf, pending } = answersAt(cwd);
      return withShelf(shelf, {
        work: writingAll(pending, (all) => claim({ owner, pending: all, asks, holdMs })),
        patienceMs: Math.min(LONGEST_WAIT_MS, holdMs * SHARE_OF_HOLD),
      }).pipe(
        Effect.flatMap(noted),
        Effect.map(Option.getOrElse(() => withoutShelf(pending, asks))),
      );
    });

const lookIn =
  ({ answersAt }: Keeper) =>
  ({ cwd, asks }: LookRequest): Effect.Effect<SavedAnswers, never, StoreServices | Troubles> =>
    Effect.suspend(() => {
      const { shelf, pending } = answersAt(cwd);
      const known = answersIn(pending, asks);
      const missing = missingIn(known, asks);
      if (Arr.isReadonlyArrayEmpty(missing)) {
        return Effect.succeed(known);
      }
      return withShelf(shelf, {
        work: (sql) => savedFor(sql, missing),
        patienceMs: LONGEST_WAIT_MS,
      }).pipe(
        Effect.flatMap(noted),
        Effect.map(Option.getOrElse(() => ({}))),
        Effect.map((saved) => ({ ...known, ...saved })),
        Effect.uninterruptible,
      );
    });

const writePending =
  ({ owner }: Keeper) =>
  ({ shelf, pending }: FolderAnswers): Effect.Effect<void, never, StoreServices | Troubles> =>
    Effect.suspend(() => {
      if (pending.isEmpty()) {
        return Effect.void;
      }
      return withShelf(shelf, {
        work: writingAll(pending, (all) => saveAnswers({ owner, pending: all })),
        patienceMs: LONGEST_WAIT_MS,
      }).pipe(Effect.flatMap(noted), Effect.asVoid);
    });

const closeFolder = (
  keeper: Keeper,
): ((folder: FolderAnswers) => Effect.Effect<void, never, StoreServices | Troubles>) =>
  Effect.fn(function* close(folder: FolderAnswers) {
    yield* wakeShelf(folder.shelf);
    yield* writePending(keeper)(folder);
    yield* closeShelf(folder.shelf);
  });

export class AnswerStore extends Context.Service<
  AnswerStore,
  {
    readonly claim: (request: ClaimRequest) => Effect.Effect<Claimed>;
    readonly look: (request: LookRequest) => Effect.Effect<SavedAnswers>;
    readonly save: (request: SaveRequest) => Effect.Effect<void>;
  }
>()("@r_masseater/oxlint-plugin-decision/saved-answers/answer-store/AnswerStore") {}

/**
 * @hime5 oxlint-plugin-decision.answer-store.answer-store-layer
 * @internal
 */
export const answerStoreLayer = Layer.effect(
  AnswerStore,
  Effect.gen(function* make() {
    const services = yield* Effect.context<StoreServices | Troubles>();
    const mark = yield* Random.next;
    const keeper = makeKeeper(ownerOf(String(mark)));
    yield* Effect.addFinalizer(() =>
      Effect.forEach(keeper.folders(), closeFolder(keeper), { concurrency: 1 }).pipe(
        Effect.provideContext(services),
      ),
    );
    const toWrite = yield* Queue.unbounded<FolderAnswers>();
    yield* Queue.take(toWrite).pipe(
      Effect.flatMap(writePending(keeper)),
      Effect.forever,
      Effect.forkScoped,
    );
    return {
      claim: (request): Effect.Effect<Claimed> =>
        Effect.provideContext(claimIn(keeper)(request), services),
      look: (request): Effect.Effect<SavedAnswers> =>
        Effect.provideContext(lookIn(keeper)(request), services),
      save: ({ cwd, ...settled }): Effect.Effect<void> =>
        Effect.suspend(() => {
          const folder = keeper.answersAt(cwd);
          folder.pending.add(settled);
          return Queue.offer(toWrite, folder);
        }),
    };
  }),
);
