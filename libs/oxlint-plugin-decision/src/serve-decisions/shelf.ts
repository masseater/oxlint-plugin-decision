import { SqliteClient } from "@effect/sql-sqlite-node";
import { once } from "@r_masseater/node-repo/local-state";
import { reasonOf } from "@r_masseater/quinvaro";
import {
  Context,
  Effect,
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
} from "effect";
import type { Path } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { SqlClient, SqlError } from "effect/sql";

import { nowMs } from "#/decision/index.ts";
import { LAYOUT, databaseIn, folderIn, hasLayout } from "#/saved-answers/index.ts";

/** @hime5 oxlint-plugin-decision.shelf.native-wait */
const NATIVE_WAIT = "20 millis";

/** @hime5 oxlint-plugin-decision.shelf.retry-every */
const RETRY_EVERY = "10 millis";

/** @hime5 oxlint-plugin-decision.shelf.rest-ms */
const REST_MS = 10_000;

/** @hime5 oxlint-plugin-decision.shelf.never-rested */
const NEVER_RESTED = 0;

/** @hime5 oxlint-plugin-decision.shelf.one-at-a-time */
const ONE_AT_A_TIME = 1;

/** @hime5 oxlint-plugin-decision.shelf.primary-codes */
const PRIMARY_CODES = 256;

/** @hime5 oxlint-plugin-decision.shelf.corrupt */
const CORRUPT = 11;

/** @hime5 oxlint-plugin-decision.shelf.not-a-database */
const NOT_A_DATABASE = 26;

/** @hime5 oxlint-plugin-decision.shelf.side-files */
const DATABASE_FILES: readonly string[] = ["", "-wal", "-shm"];

/** @hime5 oxlint-plugin-decision.shelf.old-tables */
const TABLES: readonly string[] = ["effect_key_value_store", "answers", "asking"];

/** @hime5 oxlint-plugin-decision.shelf.sqlite-cause */
const SqliteCause = Schema.Struct({ errcode: Schema.Int });

const decodeCause = Schema.decodeUnknownOption(SqliteCause);

/** @hime5 oxlint-plugin-decision.shelf.sound-row */
const SoundRow = Schema.Struct({ quick_check: Schema.Literal("ok") });

const isSoundRow = Schema.is(SoundRow);

/**
 * @hime5 oxlint-plugin-decision.shelf.store-error
 * @internal
 */
export type StoreError = SqlError.SqlError | PlatformError;

/**
 * @internal
 * @hime5 oxlint-plugin-decision.serve-decisions.shelf.store-services
 */
export type StoreServices = FileSystem.FileSystem | Path.Path;

/** @hime5 oxlint-plugin-decision.shelf.open-shelf */
interface OpenShelf {
  readonly sql: SqlClient.SqlClient;
  readonly scope: Scope.Closeable;
}

/** @hime5 oxlint-plugin-decision.shelf.shelf */
export interface Shelf {
  readonly cwd: string;
  readonly turn: Semaphore.Semaphore;
  readonly open: MutableRef.MutableRef<Option.Option<OpenShelf>>;
  readonly restUntil: MutableRef.MutableRef<number>;
}

export const makeShelf = (cwd: string): Shelf => ({
  cwd,
  turn: Semaphore.makeUnsafe(ONE_AT_A_TIME),
  open: MutableRef.make(Option.none<OpenShelf>()),
  restUntil: MutableRef.make(NEVER_RESTED),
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
  for (const table of TABLES) {
    yield* sql`DROP TABLE IF EXISTS ${sql(table)}`;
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

const openShelf = Effect.fnUntraced(function* openShelf({ cwd, open }: Shelf) {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory(folderIn(cwd), { recursive: true });
  const scope = yield* Scope.make();
  const sql = yield* connect(cwd, scope).pipe(
    Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause))),
  );
  MutableRef.set(open, Option.some({ sql, scope }));
  return sql;
});

export const closeShelf = ({ open }: Shelf): Effect.Effect<void> =>
  Effect.suspend(() => {
    const closing = MutableRef.get(open);
    MutableRef.set(open, Option.none());
    return Option.match(closing, {
      onNone: () => Effect.void,
      onSome: ({ scope }) => Scope.close(scope, Exit.void),
    });
  });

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

/** @internal */
export type Work<Value> = (sql: SqlClient.SqlClient) => Effect.Effect<Value, SqlError.SqlError>;

interface Use<Value> {
  readonly work: Work<Value>;
  readonly patienceMs: number;
}

const connectionTo = (
  shelf: Shelf,
): Effect.Effect<SqlClient.SqlClient, StoreError, StoreServices> =>
  Effect.suspend(() =>
    shelf.open.pipe(
      MutableRef.get,
      Option.match({
        onNone: () => openShelf(shelf),
        onSome: ({ sql }) => Effect.succeed(sql),
      }),
    ),
  );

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
        yield* once({ in: folderIn(shelf.cwd), name: "repair" }, removeBroken(shelf.cwd));
      }
      return yield* patiently(shelf, use);
    });

export type Used<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly trouble: Option.Option<string> };

const giveUp =
  (shelf: Shelf) =>
  (error: StoreError): Effect.Effect<Used<never>> =>
    Effect.gen(function* rest() {
      yield* closeShelf(shelf);
      MutableRef.set(shelf.restUntil, nowMs() + REST_MS);
      const trouble = `the answers are not saved in ${databaseIn(shelf.cwd)}: ${reasonOf(error)}`;
      return { ok: false, trouble: Option.some(trouble) } as const;
    });

/** @internal */
export const withShelf = <Value>(
  shelf: Shelf,
  use: Use<Value>,
): Effect.Effect<Used<Value>, never, StoreServices> => {
  const used = Effect.suspend((): Effect.Effect<Used<Value>, never, StoreServices> => {
    if (nowMs() < MutableRef.get(shelf.restUntil)) {
      return Effect.succeed({ ok: false, trouble: Option.none() });
    }
    return patiently(shelf, use).pipe(
      Effect.catchIf((error) => !isBusy(error), afresh(shelf, use)),
      Effect.matchEffect({
        onSuccess: (value) => Effect.succeed<Used<Value>>({ ok: true, value }),
        onFailure: giveUp(shelf),
      }),
    );
  });
  return shelf.turn.withPermit(used);
};
