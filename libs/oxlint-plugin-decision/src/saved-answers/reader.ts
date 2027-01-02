import { SqliteClient } from "@effect/sql-sqlite-node";
import { Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";

import type { KeyedAsk } from "#/ask/index.ts";

import { databaseIn, savedFor } from "./database.ts";
import type { SavedAnswers } from "./database.ts";

/** @hime5 oxlint-plugin-decision.reader.no-wait */
const NO_WAIT = "0 millis";

const read = Effect.fnUntraced(function* read(cwd: string, asks: readonly KeyedAsk[]) {
  const layer = SqliteClient.layer({
    filename: databaseIn(cwd),
    readonly: true,
    busyTimeout: NO_WAIT,
  });
  const context = yield* Layer.build(layer);
  const sql = Context.get(context, SqlClient.SqlClient);
  return yield* savedFor(sql, asks);
});

export const readSaved = (cwd: string, asks: readonly KeyedAsk[]): Effect.Effect<SavedAnswers> =>
  read(cwd, asks).pipe(
    Effect.scoped,
    Effect.tapError(Effect.logDebug),
    Effect.catchCause(() => Effect.succeed<SavedAnswers>({})),
  );
