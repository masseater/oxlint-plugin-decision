import {
  Array as Arr,
  Context,
  Effect,
  Layer,
  MutableRef,
  Option,
  Random,
  Record as Rec,
  pipe,
} from "effect";

import type { KeyedAsk } from "#/decision/index.ts";

import { claim, keysOf, ownerOf, settle } from "./claims.ts";
import type { Claimed, SavedAnswers } from "./claims.ts";
import { closeShelf, makeShelf, withShelf } from "./shelf.ts";
import type { Shelf, StoreServices, Used } from "./shelf.ts";

/** @hime5 oxlint-plugin-decision.answer-store.longest-wait-ms */
const LONGEST_WAIT_MS = 1000;

/** @hime5 oxlint-plugin-decision.answer-store.share-of-hold */
const SHARE_OF_HOLD = 4;

/** @hime5 oxlint-plugin-decision.answer-store.never-rested */
const NEVER_RESTED = 0;

/** @hime5 oxlint-plugin-decision.answer-store.claim-request */
export interface ClaimRequest {
  readonly cwd: string;
  readonly asks: readonly KeyedAsk[];
  readonly holdMs: number;
}

/** @hime5 oxlint-plugin-decision.answer-store.save-request */
export interface SaveRequest {
  readonly cwd: string;
  readonly answers: SavedAnswers;
  readonly done: readonly string[];
}

/** @hime5 oxlint-plugin-decision.answer-store.place */
interface Place {
  readonly shelf: Shelf;
  readonly unsaved: MutableRef.MutableRef<SavedAnswers>;
}

/** @hime5 oxlint-plugin-decision.answer-store.keeper */
interface Keeper {
  readonly owner: string;
  readonly placeAt: (cwd: string) => Place;
  readonly places: () => readonly Place[];
  readonly troubles: MutableRef.MutableRef<readonly string[]>;
}

const makeKeeper = (owner: string): Keeper => {
  const places = new Map<string, Place>();
  return {
    owner,
    placeAt: (cwd): Place =>
      places.getOrInsertComputed(cwd, () => ({
        shelf: makeShelf(cwd),
        unsaved: MutableRef.make<SavedAnswers>({}),
      })),
    places: (): readonly Place[] => [...places.values()],
    troubles: MutableRef.make<readonly string[]>([]),
  };
};

const noted =
  ({ troubles }: Keeper) =>
  <Value>(used: Used<Value>): Option.Option<Value> => {
    if (used.ok) {
      return Option.some(used.value);
    }
    MutableRef.update(troubles, Arr.appendAll(Option.toArray(used.trouble)));
    return Option.none();
  };

const forget = ({ unsaved }: Place, saved: SavedAnswers): void => {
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
  ({ cwd, asks, holdMs }: ClaimRequest): Effect.Effect<Claimed, never, StoreServices> =>
    Effect.suspend(() => {
      const place = keeper.placeAt(cwd);
      const unsaved = MutableRef.get(place.unsaved);
      return withShelf(place.shelf, {
        work: claim({ owner: keeper.owner, unsaved, asks, holdMs }),
        patienceMs: Math.min(LONGEST_WAIT_MS, holdMs / SHARE_OF_HOLD),
      }).pipe(
        Effect.map(noted(keeper)),
        Effect.map(
          Option.match({
            onNone: () => withoutShelf(MutableRef.get(place.unsaved), asks),
            onSome: (claimed) => {
              forget(place, unsaved);
              return claimed;
            },
          }),
        ),
      );
    });

const forgetKept =
  (keeper: Keeper, place: Place, answers: SavedAnswers) =>
  (used: Used<void>): void => {
    if (Option.isSome(noted(keeper)(used))) {
      forget(place, answers);
    }
  };

const saveIn =
  (keeper: Keeper) =>
  ({ cwd, answers, done }: SaveRequest): Effect.Effect<void, never, StoreServices> =>
    Effect.suspend(() => {
      const place = keeper.placeAt(cwd);
      MutableRef.update(place.unsaved, (rest) => ({ ...rest, ...answers }));
      return withShelf(place.shelf, {
        work: settle({ owner: keeper.owner, answers, done }),
        patienceMs: LONGEST_WAIT_MS,
      }).pipe(Effect.map(forgetKept(keeper, place, answers)));
    });

const closePlace =
  (keeper: Keeper) =>
  ({ shelf, unsaved }: Place): Effect.Effect<void, never, StoreServices> =>
    Effect.gen(function* close() {
      const answers = MutableRef.get(unsaved);
      if (!Rec.isEmptyReadonlyRecord(answers)) {
        MutableRef.set(shelf.restUntil, NEVER_RESTED);
        yield* saveIn(keeper)({ cwd: shelf.cwd, answers, done: Rec.keys(answers) });
      }
      yield* closeShelf(shelf);
    });

/** @internal */
export class AnswerStore extends Context.Service<
  AnswerStore,
  {
    readonly claim: (request: ClaimRequest) => Effect.Effect<Claimed>;
    readonly save: (request: SaveRequest) => Effect.Effect<void>;
    readonly troubles: Effect.Effect<readonly string[]>;
  }
>()("@r_masseater/oxlint-plugin-decision/serve-decisions/answer-store/AnswerStore") {}

/**
 * @hime5 oxlint-plugin-decision.answer-store.answer-store-layer
 * @internal
 */
export const answerStoreLayer = Layer.effect(
  AnswerStore,
  Effect.gen(function* make() {
    const services = yield* Effect.context<StoreServices>();
    const mark = yield* Random.next;
    const keeper = makeKeeper(ownerOf(String(mark)));
    yield* Effect.addFinalizer(() =>
      Effect.forEach(keeper.places(), closePlace(keeper), { concurrency: 1 }).pipe(
        Effect.provideContext(services),
      ),
    );
    return {
      claim: (request): Effect.Effect<Claimed> =>
        Effect.provideContext(claimIn(keeper)(request), services),
      save: (request): Effect.Effect<void> =>
        Effect.provideContext(saveIn(keeper)(request), services),
      troubles: Effect.sync(() => MutableRef.getAndSet(keeper.troubles, [])),
    };
  }),
);
