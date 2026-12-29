import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Option, Record as Rec, Result, Schema, pipe } from "effect";
import type { SqlClient, SqlError } from "effect/sql";

import { answerTo } from "#/ask/index.ts";
import type { Answer, KeyedAsk } from "#/ask/index.ts";
import { TOOL_NAME } from "#/tool-name.ts";

/** @hime5 oxlint-plugin-decision.database.folder */
const FOLDER = `node_modules/.cache/${TOOL_NAME}`;

/** @hime5 oxlint-plugin-decision.database.file */
const FILE = "answers-10.db";

export const folderIn = (cwd: string): string => `${cwd}/${FOLDER}`;

export const databaseIn = (cwd: string): string => `${folderIn(cwd)}/${FILE}`;

/** @hime5 oxlint-plugin-decision.database.saved-answer */
interface SavedAnswer {
  readonly model: string;
  readonly answer: Answer;
}

/** @hime5 oxlint-plugin-decision.database.saved-answers */
export type SavedAnswers = Readonly<Record<string, SavedAnswer>>;

/** @internal */
export const layOut = Effect.fnUntraced(function* layOut(sql: SqlClient.SqlClient) {
  yield* sql`CREATE TABLE IF NOT EXISTS answers (key TEXT PRIMARY KEY, model TEXT NOT NULL, answer TEXT NOT NULL) WITHOUT ROWID`;
  yield* sql`CREATE TABLE IF NOT EXISTS asking (key TEXT PRIMARY KEY, owner TEXT NOT NULL, until INTEGER NOT NULL) WITHOUT ROWID`;
});

/** @hime5 oxlint-plugin-decision.database.answer-row */
const AnswerRow = Schema.Struct({
  key: Schema.String,
  model: Schema.NonEmptyString,
  answer: Schema.fromJsonString(Schema.Unknown),
});

const decodeRow = Schema.decodeUnknownOption(AnswerRow);

const savedIn =
  (asks: ReadonlyMap<string, KeyedAsk>) =>
  (row: unknown): Option.Option<readonly [string, SavedAnswer]> =>
    decodeRow(row).pipe(
      Option.flatMap(({ key, model, answer: value }) =>
        Option.fromUndefinedOr(asks.get(key)).pipe(
          Option.flatMap((ask) => Result.getSuccess(answerTo(ask, value))),
          Option.map((answer) => [key, { model, answer }]),
        ),
      ),
    );

/** @internal */
export const savedFor = (
  sql: SqlClient.SqlClient,
  asks: readonly KeyedAsk[],
): Effect.Effect<SavedAnswers, SqlError.SqlError> => {
  const byKey = new Map(
    pipe(
      asks,
      Arr.map((ask) => [ask.key, ask]),
    ),
  );
  const keys = toJson(Arr.fromIterable(byKey.keys()));
  return Effect.map(
    sql`SELECT key, model, answer FROM answers WHERE key IN (SELECT value FROM json_each(${keys}))`,
    (rows) => pipe(rows, Arr.map(savedIn(byKey)), Arr.getSomes, Rec.fromEntries),
  );
};
