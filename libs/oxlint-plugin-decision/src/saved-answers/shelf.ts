import { SqliteClient } from "@effect/sql-sqlite-node";
import { once } from "@r_masseater/node-repo/local-state";
import { reasonOf } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Context,
  Effect,
  Equal,
  Exit,
  FileSystem,
  Layer,
  MutableRef,
  Option,
  Predicate,
  Record as Rec,
  Schedule,
  Schema,
  Scope,
  Semaphore,
  pipe,
} from "effect";
import type { Path } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { SqlClient, SqlError } from "effect/sql";

import { nowMs } from "#/now-ms.ts";

import { databaseIn, folderIn, layOut } from "./database.ts";

/** @hime5 oxlint-plugin-decision.shelf.native-wait */
const NATIVE_WAIT = "20 millis";

/** @hime5 oxlint-plugin-decision.shelf.retry-every */
const RETRY_EVERY = "10 millis";

/** @hime5 oxlint-plugin-decision.shelf.rest-ms */
const REST_MS = 10_000;

/** @hime5 oxlint-plugin-decision.shelf.one-at-a-time */
const ONE_AT_A_TIME = 1;

/** @hime5 oxlint-plugin-decision.shelf.primary-codes */
const PRIMARY_CODES = 256;

/** @hime5 oxlint-plugin-decision.shelf.broken-codes */
const BROKEN_CODES = { corrupt: 11, notADatabase: 26, shortRead: 522 };

/** @hime5 oxlint-plugin-decision.shelf.database-files */
const DATABASE_FILES: readonly string[] = ["", "-wal", "-shm"];

/** @hime5 oxlint-plugin-decision.shelf.sqlite-cause */
const SqliteCause = Schema.Struct({ errcode: Schema.Int });

const decodeCause = Schema.decodeUnknownOption(SqliteCause);

/** @hime5 oxlint-plugin-decision.shelf.sound-row */
const SoundRow = Schema.Struct({ quick_check: Schema.Literal("ok") });

const isSoundRow = Schema.is(SoundRow);

/** @hime5 oxlint-plugin-decision.shelf.store-error */
type StoreError = SqlError.SqlError | PlatformError;

/**
 * @hime5 oxlint-plugin-decision.shelf.store-services
 * @internal
 */
export type StoreServices = FileSystem.FileSystem | Path.Path;

/** @hime5 oxlint-plugin-decision.shelf.state */
type ShelfState =
  | { readonly kind: "closed" }
  | {
      readonly kind: "open";
      readonly file: Option.Option<string>;
      readonly sql: SqlClient.SqlClient;
      readonly scope: Scope.Closeable;
    }
  | { readonly kind: "resting"; readonly until: number };

/**
 * @hime5 oxlint-plugin-decision.shelf.shelf
 * @internal
 */
export interface Shelf {
  readonly cwd: string;
  readonly turn: Semaphore.Semaphore;
  readonly state: MutableRef.MutableRef<ShelfState>;
}

export const makeShelf = (cwd: string): Shelf => ({
  cwd,
  turn: Semaphore.makeUnsafe(ONE_AT_A_TIME),
  state: MutableRef.make<ShelfState>({ kind: "closed" }),
});

const isBusy = (error: StoreError): boolean =>
  SqlError.isSqlError(error) && Predicate.isTagged(error.reason, "LockTimeoutError");

const isBroken = (error: StoreError): boolean =>
  SqlError.isSqlError(error) &&
  Option.exists(decodeCause(error.reason.cause), ({ errcode }) =>
    pipe(
      Rec.values(BROKEN_CODES),
      Arr.some((code) => code === errcode || code === errcode % PRIMARY_CODES),
    ),
  );

const connect = Effect.fnUntraced(function* connect(cwd: string, scope: Scope.Closeable) {
  const context = yield* Layer.buildWithScope(
    SqliteClient.layer({ filename: databaseIn(cwd), busyTimeout: NATIVE_WAIT }),
    scope,
  );
  const sql = Context.get(context, SqlClient.SqlClient);
  yield* sql`PRAGMA synchronous = NORMAL`;
  yield* layOut(sql);
  return sql;
});

const fileIn = Effect.fnUntraced(function* fileIn(cwd: string) {
  const fs = yield* FileSystem.FileSystem;
  const info = yield* fs.stat(databaseIn(cwd)).pipe(
    Effect.asSome,
    Effect.catchReason("PlatformError", "NotFound", () =>
      Effect.succeed(Option.none<FileSystem.File.Info>()),
    ),
  );
  return info.pipe(Option.map(({ dev, ino }) => `${String(dev)}/${String(Option.getOrNull(ino))}`));
});

const openShelf = Effect.fnUntraced(function* openShelf({ cwd, state }: Shelf) {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory(folderIn(cwd), { recursive: true });
  const scope = yield* Scope.make();
  const sql = yield* connect(cwd, scope).pipe(
    Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause))),
  );
  const file = yield* fileIn(cwd);
  MutableRef.set(state, { kind: "open", file, sql, scope });
  return sql;
});

export const closeShelf = ({ state }: Shelf): Effect.Effect<void> =>
  Effect.suspend(() => {
    const before = MutableRef.get(state);
    if (before.kind !== "open") {
      return Effect.void;
    }
    MutableRef.set(state, { kind: "closed" });
    return Scope.close(before.scope, Exit.void);
  });

export const wakeShelf = ({ state }: Shelf): Effect.Effect<void> =>
  Effect.sync(() => {
    if (MutableRef.get(state).kind === "resting") {
      MutableRef.set(state, { kind: "closed" });
    }
  });

const isSound = (cwd: string): Effect.Effect<boolean, SqlError.SqlError> =>
  Effect.scoped(
    Effect.gen(function* check() {
      const layer = SqliteClient.layer({ filename: databaseIn(cwd), busyTimeout: NATIVE_WAIT });
      const context = yield* Layer.build(layer);
      const sql = Context.get(context, SqlClient.SqlClient);
      const [row] = yield* sql`PRAGMA quick_check(1)`;
      return isSoundRow(row);
    }),
  ).pipe(Effect.catchIf(isBroken, () => Effect.succeed(false)));

const removeBroken = Effect.fnUntraced(function* removeBroken(cwd: string) {
  if (yield* isSound(cwd)) {
    return;
  }
  const fs = yield* FileSystem.FileSystem;
  for (const suffix of DATABASE_FILES) {
    yield* fs.remove(`${databaseIn(cwd)}${suffix}`, { force: true });
  }
});

const repair = (cwd: string): Effect.Effect<Option.Option<void>, StoreError, StoreServices> =>
  once({ in: folderIn(cwd), name: "repair" }, removeBroken(cwd));

/** @internal */
export type Work<Value> = (sql: SqlClient.SqlClient) => Effect.Effect<Value, SqlError.SqlError>;

interface Use<Value> {
  readonly work: Work<Value>;
  readonly patienceMs: number;
}

const connectionTo = Effect.fnUntraced(function* connectionTo(shelf: Shelf) {
  const state = MutableRef.get(shelf.state);
  if (state.kind !== "open") {
    return yield* openShelf(shelf);
  }
  const file = yield* fileIn(shelf.cwd);
  if (Option.isSome(file) && Equal.equals(file, state.file)) {
    return state.sql;
  }
  yield* closeShelf(shelf);
  return yield* openShelf(shelf);
});

const patiently = <Value>(
  shelf: Shelf,
  { work, patienceMs }: Use<Value>,
): Effect.Effect<Value, StoreError, StoreServices> => {
  const schedule = Schedule.spaced(RETRY_EVERY).pipe(Schedule.upTo({ duration: patienceMs }));
  return connectionTo(shelf).pipe(Effect.flatMap(work), Effect.retry({ while: isBusy, schedule }));
};

const afresh = <Value>(
  shelf: Shelf,
  use: Use<Value>,
): ((error: StoreError) => Effect.Effect<Value, StoreError, StoreServices>) =>
  Effect.fn(function* again(reason: StoreError) {
    yield* closeShelf(shelf);
    if (isBroken(reason)) {
      yield* repair(shelf.cwd);
    }
    return yield* patiently(shelf, use);
  });

export type Used<Value> =
  | { readonly kind: "done"; readonly value: Value }
  | { readonly kind: "failed"; readonly trouble: string }
  | { readonly kind: "resting" };

const causeOf = (error: StoreError): unknown => {
  if (SqlError.isSqlError(error)) {
    return error.reason.cause;
  }
  return error;
};

const giveUp = (shelf: Shelf): ((error: StoreError) => Effect.Effect<Used<never>>) =>
  Effect.fn(function* rest(failure: StoreError) {
    yield* closeShelf(shelf);
    MutableRef.set(shelf.state, { kind: "resting", until: nowMs() + REST_MS });
    const trouble = `the answers are not saved in ${databaseIn(shelf.cwd)}: ${failure.pipe(causeOf, reasonOf)}`;
    return { kind: "failed", trouble } as const;
  });

const isResting = ({ state }: Shelf): boolean => {
  const now = MutableRef.get(state);
  return now.kind === "resting" && nowMs() < now.until;
};

/** @internal */
export const withShelf = <Value>(
  shelf: Shelf,
  use: Use<Value>,
): Effect.Effect<Used<Value>, never, StoreServices> => {
  const used = Effect.suspend((): Effect.Effect<Used<Value>, never, StoreServices> => {
    if (isResting(shelf)) {
      return Effect.succeed({ kind: "resting" });
    }
    return patiently(shelf, use).pipe(
      Effect.catchIf((error) => !isBusy(error), afresh(shelf, use)),
      Effect.matchEffect({
        onSuccess: (value) => Effect.succeed<Used<Value>>({ kind: "done", value }),
        onFailure: giveUp(shelf),
      }),
    );
  });
  return shelf.turn.withPermit(used);
};
