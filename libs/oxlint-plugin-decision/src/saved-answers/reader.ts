import { SqliteClient } from "@effect/sql-sqlite-node";
import { Context, Effect, Exit, Function as Fn, Layer, Option, Scope } from "effect";
import { SqlClient } from "effect/sql";

import { runOrElse } from "#/decision/index.ts";
import type { KeyedAsk } from "#/decision/index.ts";

import { databaseIn, hasLayout, savedFor } from "./database.ts";
import type { SavedAnswer } from "./database.ts";

/** @hime5 oxlint-plugin-decision.saved-reader.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 oxlint-plugin-decision.saved-reader.no-wait */
const NO_WAIT = "0 millis";

/** @hime5 oxlint-plugin-decision.saved-reader.reader */
interface Reader {
  readonly sql: SqlClient.SqlClient;
  readonly scope: Scope.Closeable;
}

/** @hime5 oxlint-plugin-decision.saved-reader.readers */
const readers = new Map<string, Reader>();

const closeReader = (cwd: string): Effect.Effect<void> =>
  Effect.suspend(() => {
    const reader = Option.fromUndefinedOr(readers.get(cwd));
    readers.delete(cwd);
    return Option.match(reader, {
      onNone: () => Effect.void,
      onSome: ({ scope }) => Scope.close(scope, Exit.void),
    });
  });

const openReader = Effect.fn(function* openReader(cwd: string) {
  const scope = yield* Scope.make();
  const layer = SqliteClient.layer({
    filename: databaseIn(cwd),
    readonly: true,
    busyTimeout: NO_WAIT,
  });
  const context = yield* Layer.buildWithScope(layer, scope);
  const reader: Reader = { sql: Context.get(context, SqlClient.SqlClient), scope };
  readers.set(cwd, reader);
  return reader;
});

const readerAt = (cwd: string): ReturnType<typeof openReader> =>
  Option.match(Option.fromUndefinedOr(readers.get(cwd)), {
    onNone: () => openReader(cwd),
    onSome: (reader) => Effect.succeed(reader),
  });

const read = Effect.fn(function* read(cwd: string, asks: readonly KeyedAsk[]) {
  const { sql } = yield* readerAt(cwd);
  if (yield* hasLayout(sql)) {
    return yield* savedFor(sql, asks);
  }
  yield* closeReader(cwd);
  return {};
});

export const readSaved: {
  (asks: readonly KeyedAsk[]): (cwd: string) => Readonly<Record<string, SavedAnswer>>;
  (cwd: string, asks: readonly KeyedAsk[]): Readonly<Record<string, SavedAnswer>>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (cwd: string, asks: readonly KeyedAsk[]): Readonly<Record<string, SavedAnswer>> =>
    read(cwd, asks).pipe(
      Effect.onError(() => closeReader(cwd)),
      runOrElse(() => ({})),
    ),
);

export const closeReaders = (): void => {
  const closing = Effect.forEach([...readers.keys()], closeReader, {
    concurrency: 1,
    discard: true,
  });
  runOrElse(closing, Fn.constVoid);
};
