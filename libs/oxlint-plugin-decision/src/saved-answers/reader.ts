import { SqliteClient } from "@effect/sql-sqlite-node";
import { once } from "@r_masseater/quinvaro";
import { Context, Effect, Exit, Function as Fn, Layer, Option, Scope } from "effect";
import { SqlClient } from "effect/sql";

import { runOrElse } from "#/run-or-else.ts";

import { databaseIn, hasLayout, savedFor } from "./database.ts";
import type { KeyedAsks, SavedAnswers } from "./database.ts";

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

const closeReaders = (): void => {
  const closing = Effect.forEach([...readers.keys()], closeReader, {
    concurrency: 1,
    discard: true,
  });
  runOrElse(closing, Fn.constVoid);
};

/** @hime5 oxlint-plugin-decision.saved-reader.close-at-exit */
const closeAtExit = once(() => globalThis.process.once("exit", closeReaders));

const openReader = Effect.fn(function* openReader(cwd: string) {
  closeAtExit();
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

const read = Effect.fn(function* read(cwd: string, asks: KeyedAsks) {
  const { sql } = yield* readerAt(cwd);
  if (yield* hasLayout(sql)) {
    return yield* savedFor(sql, asks);
  }
  yield* closeReader(cwd);
  return {};
});

export const readSaved = (cwd: string, asks: KeyedAsks): SavedAnswers =>
  read(cwd, asks).pipe(
    Effect.onError(() => closeReader(cwd)),
    runOrElse(() => ({})),
  );
