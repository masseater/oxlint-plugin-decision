import {
  Array as Arr,
  Context,
  Effect,
  Function as Fn,
  Layer,
  MutableRef,
  Option,
  Random,
  Record as Rec,
  pipe,
} from "effect";

import type { KeyedAsk } from "#/ask/index.ts";
import { Troubles } from "#/troubles.ts";

import { claim, keysOf, ownerOf, saveAnswers } from "./claims.ts";
import type { Claimed } from "./claims.ts";
import type { SavedAnswers } from "./database.ts";
import { closeShelf, makeShelf, wakeShelf, withShelf } from "./shelf.ts";
import type { Shelf, StoreServices, Used } from "./shelf.ts";

/** @hime5 oxlint-plugin-decision.answer-store.longest-wait-ms */
const LONGEST_WAIT_MS = 1000;

/** @hime5 oxlint-plugin-decision.answer-store.share-of-hold */
const SHARE_OF_HOLD = 0.25;

/** @hime5 oxlint-plugin-decision.answer-store.claim-request */
interface ClaimRequest {
  readonly cwd: string;
  readonly asks: readonly KeyedAsk[];
  readonly holdMs: number;
}

/** @hime5 oxlint-plugin-decision.answer-store.save-request */
interface SaveRequest {
  readonly cwd: string;
  readonly answers: SavedAnswers;
  readonly done: readonly string[];
}

/** @hime5 oxlint-plugin-decision.answer-store.folder-answers */
interface FolderAnswers {
  readonly shelf: Shelf;
  readonly unsaved: MutableRef.MutableRef<SavedAnswers>;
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
        unsaved: MutableRef.make<SavedAnswers>({}),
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

const forget = ({ unsaved }: FolderAnswers, saved: SavedAnswers): void => {
  MutableRef.update(
    unsaved,
    Rec.filter((answer, key) => saved[key] !== answer),
  );
};

const withoutShelf = (unsaved: SavedAnswers, asks: readonly KeyedAsk[]): Claimed => {
  const wanted = new Set(keysOf(asks));
  return {
    saved: pipe(
      unsaved,
      Rec.filter((_answer, key) => wanted.has(key)),
    ),
    mine: pipe(
      asks,
      Arr.filter(({ key }) => !Rec.has(unsaved, key)),
    ),
    others: [],
  };
};

const claimIn =
  (keeper: Keeper) =>
  ({ cwd, asks, holdMs }: ClaimRequest): Effect.Effect<Claimed, never, StoreServices | Troubles> =>
    Effect.suspend(() => {
      const folder = keeper.answersAt(cwd);
      const unsaved = MutableRef.get(folder.unsaved);
      return withShelf(folder.shelf, {
        work: claim({ owner: keeper.owner, unsaved, asks, holdMs }),
        patienceMs: Math.min(LONGEST_WAIT_MS, holdMs * SHARE_OF_HOLD),
      }).pipe(
        Effect.flatMap(noted),
        Effect.map(
          Option.match({
            onNone: () => withoutShelf(MutableRef.get(folder.unsaved), asks),
            onSome: (claimed) => {
              forget(folder, unsaved);
              return claimed;
            },
          }),
        ),
      );
    });

const saveIn =
  (keeper: Keeper) =>
  ({ cwd, answers, done }: SaveRequest): Effect.Effect<void, never, StoreServices | Troubles> =>
    Effect.suspend(() => {
      const folder = keeper.answersAt(cwd);
      MutableRef.update(folder.unsaved, (rest) => ({ ...rest, ...answers }));
      return withShelf(folder.shelf, {
        work: saveAnswers({ owner: keeper.owner, answers, done }),
        patienceMs: LONGEST_WAIT_MS,
      }).pipe(
        Effect.flatMap(noted),
        Effect.map(
          Option.match({
            onNone: Fn.constVoid,
            onSome: () => {
              forget(folder, answers);
            },
          }),
        ),
      );
    });

const closeFolder =
  (keeper: Keeper) =>
  ({ shelf, unsaved }: FolderAnswers): Effect.Effect<void, never, StoreServices | Troubles> =>
    Effect.gen(function* close() {
      const answers = MutableRef.get(unsaved);
      if (!Rec.isEmptyReadonlyRecord(answers)) {
        wakeShelf(shelf);
        yield* saveIn(keeper)({ cwd: shelf.cwd, answers, done: Rec.keys(answers) });
      }
      yield* closeShelf(shelf);
    });

export class AnswerStore extends Context.Service<
  AnswerStore,
  {
    readonly claim: (request: ClaimRequest) => Effect.Effect<Claimed>;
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
    return {
      claim: (request): Effect.Effect<Claimed> =>
        Effect.provideContext(claimIn(keeper)(request), services),
      save: (request): Effect.Effect<void> =>
        Effect.provideContext(saveIn(keeper)(request), services),
    };
  }),
);
