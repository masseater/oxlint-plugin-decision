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

import { LAYOUT, databaseIn, folderIn, hasLayout } from "./database.ts";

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

/** @hime5 oxlint-plugin-decision.shelf.corrupt */
const CORRUPT = 11;

/** @hime5 oxlint-plugin-decision.shelf.not-a-database */
const NOT_A_DATABASE = 26;

/** @hime5 oxlint-plugin-decision.shelf.database-files */
const DATABASE_FILES: readonly string[] = ["", "-wal", "-shm"];

/** @hime5 oxlint-plugin-decision.shelf.table-row */
const TableRow = Schema.Struct({ name: Schema.String });

const decodeTable = Schema.decodeUnknownOption(TableRow);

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
  Option.exists(decodeCause(error.reason.cause), ({ errcode }) => {
    const code = errcode % PRIMARY_CODES;
    return code === CORRUPT || code === NOT_A_DATABASE;
  });

const layOut = Effect.fnUntraced(function* layOut(sql: SqlClient.SqlClient) {
  if (yield* hasLayout(sql)) {
    return;
  }
  const tables =
    yield* sql`SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT GLOB 'sqlite_*'`;
  for (const { name } of pipe(
    tables,
    Arr.map((row) => decodeTable(row)),
    Arr.getSomes,
  )) {
    yield* sql`DROP TABLE ${sql(name)}`;
  }
  yield* sql`CREATE TABLE answers (key TEXT PRIMARY KEY, model TEXT NOT NULL, answer TEXT NOT NULL) WITHOUT ROWID`;
  yield* sql`CREATE TABLE asking (key TEXT PRIMARY KEY, owner TEXT NOT NULL, until INTEGER NOT NULL) WITHOUT ROWID`;
  yield* sql.unsafe(`PRAGMA user_version = ${String(LAYOUT)}`);
});

const connect = Effect.fnUntraced(function* connect(cwd: string, scope: Scope.Closeable) {
  const context = yield* Layer.buildWithScope(
    SqliteClient.layer({ filename: databaseIn(cwd), busyTimeout: NATIVE_WAIT }),
    scope,
  );
  const sql = Context.get(context, SqlClient.SqlClient);
  yield* sql`PRAGMA synchronous = NORMAL`;
  if (!(yield* hasLayout(sql))) {
    yield* sql.withTransaction(layOut(sql));
  }
  return sql;
});

const fileIn = Effect.fnUntraced(function* fileIn(cwd: string) {
  const fs = yield* FileSystem.FileSystem;
  const info = yield* fs.stat(databaseIn(cwd)).pipe(Effect.option);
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

export const wakeShelf = ({ state }: Shelf): void => {
  if (MutableRef.get(state).kind === "resting") {
    MutableRef.set(state, { kind: "closed" });
  }
};

const isSound = (cwd: string): Effect.Effect<boolean> =>
  Effect.scoped(
    Effect.gen(function* check() {
      const layer = SqliteClient.layer({ filename: databaseIn(cwd), busyTimeout: NATIVE_WAIT });
      const context = yield* Layer.build(layer);
      const sql = Context.get(context, SqlClient.SqlClient);
      const [row] = yield* sql`PRAGMA quick_check(1)`;
      return isSoundRow(row);
    }),
  ).pipe(Effect.orElseSucceed(() => false));

const removeBroken = Effect.fnUntraced(function* removeBroken(cwd: string) {
  if (yield* isSound(cwd)) {
    return;
  }
  const fs = yield* FileSystem.FileSystem;
  for (const suffix of DATABASE_FILES) {
    yield* fs.remove(`${databaseIn(cwd)}${suffix}`, { force: true });
  }
});

const repair = (cwd: string): Effect.Effect<unknown, StoreError, StoreServices> =>
  once({ in: folderIn(cwd), name: "repair" }, removeBroken(cwd)).pipe(
    Effect.catchDefect(() => Effect.void),
  );

type Work<Value> = (sql: SqlClient.SqlClient) => Effect.Effect<Value, SqlError.SqlError>;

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

const afresh =
  <Value>(shelf: Shelf, use: Use<Value>) =>
  (error: StoreError): Effect.Effect<Value, StoreError, StoreServices> =>
    Effect.gen(function* again() {
      yield* closeShelf(shelf);
      if (isBroken(error)) {
        yield* repair(shelf.cwd);
      }
      return yield* patiently(shelf, use);
    });

export type Used<Value> =
  | { readonly kind: "done"; readonly value: Value }
  | { readonly kind: "failed"; readonly trouble: string }
  | { readonly kind: "resting" };

const giveUp =
  (shelf: Shelf) =>
  (error: StoreError): Effect.Effect<Used<never>> =>
    Effect.gen(function* rest() {
      yield* closeShelf(shelf);
      MutableRef.set(shelf.state, { kind: "resting", until: nowMs() + REST_MS });
      const trouble = `the answers are not saved in ${databaseIn(shelf.cwd)}: ${reasonOf(error)}`;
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
