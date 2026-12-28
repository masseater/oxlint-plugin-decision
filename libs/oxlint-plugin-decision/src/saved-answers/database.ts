import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Option, Record as Rec, Result, Schema, pipe } from "effect";
import type { SqlClient, SqlError } from "effect/sql";

import { answerTo } from "#/ask/index.ts";
import type { keyedAsks, probabilitiesOf } from "#/ask/index.ts";
import { TOOL_NAME } from "#/tool-name.ts";

/** @hime5 oxlint-plugin-decision.saved-answers.folder */
const FOLDER = `node_modules/.cache/${TOOL_NAME}`;

/** @hime5 oxlint-plugin-decision.saved-answers.file */
const FILE = "answers.db";

/** @hime5 oxlint-plugin-decision.saved-answers.layout */
export const LAYOUT = 9;

export const folderIn = (cwd: string): string => `${cwd}/${FOLDER}`;

export const databaseIn = (cwd: string): string => `${folderIn(cwd)}/${FILE}`;

export type KeyedAsks = Effect.Success<ReturnType<typeof keyedAsks>>;

/** @hime5 oxlint-plugin-decision.saved-answers.saved-answer */
interface SavedAnswer {
  readonly model: string;
  readonly answer: Parameters<typeof probabilitiesOf>[0];
}

/** @hime5 oxlint-plugin-decision.saved-answers.saved-answers */
export type SavedAnswers = Readonly<Record<string, SavedAnswer>>;

/** @hime5 oxlint-plugin-decision.saved-answers.layout-row */
const LayoutRow = Schema.Struct({ user_version: Schema.Int });

const decodeLayout = Schema.decodeUnknownOption(LayoutRow);

/** @internal */
export const hasLayout = (sql: SqlClient.SqlClient): Effect.Effect<boolean, SqlError.SqlError> =>
  Effect.map(sql`PRAGMA user_version`, ([row]) =>
    Option.exists(decodeLayout(row), ({ user_version: layout }) => layout === LAYOUT),
  );

/** @hime5 oxlint-plugin-decision.saved-answers.answer-row */
const AnswerRow = Schema.Struct({
  key: Schema.String,
  model: Schema.NonEmptyString,
  answer: Schema.fromJsonString(Schema.Unknown),
});

const decodeRow = Schema.decodeUnknownOption(AnswerRow);

const savedIn =
  (asks: ReadonlyMap<string, KeyedAsks[number]>) =>
  (row: unknown): Option.Option<readonly [string, SavedAnswer]> =>
    decodeRow(row).pipe(
      Option.flatMap(({ key, model, answer: value }) =>
        Option.fromUndefinedOr(asks.get(key)).pipe(
          Option.flatMap((ask) => Result.getSuccess(answerTo(ask, { model, value }))),
          Option.map((answer) => [key, { model, answer }]),
        ),
      ),
    );

/** @internal */
export const savedFor = (
  sql: SqlClient.SqlClient,
  asks: KeyedAsks,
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
