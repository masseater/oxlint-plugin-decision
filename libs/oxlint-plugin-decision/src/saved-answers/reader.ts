import { SqliteClient } from "@effect/sql-sqlite-node";
import { Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";

import type { KeyedAsk } from "#/ask/index.ts";
import { runOrElse } from "#/run-or-else.ts";

import { databaseIn, hasLayout, savedFor } from "./database.ts";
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
  if (yield* hasLayout(sql)) {
    return yield* savedFor(sql, asks);
  }
  return {};
});

export const readSaved = (cwd: string, asks: readonly KeyedAsk[]): SavedAnswers =>
  read(cwd, asks).pipe(
    Effect.scoped,
    runOrElse(() => ({})),
  );
