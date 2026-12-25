import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Function as Fn, Option, Record as Rec, Schema, pipe } from "effect";
import type { SqlClient, SqlError } from "effect/sql";

import { PREFIX, fits } from "#/decision/index.ts";
import type { Answer, KeyedAsk } from "#/decision/index.ts";
import { Answer as AnswerSchema } from "#/read-answer.ts";

/** @hime5 oxlint-plugin-decision.saved-answers.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 oxlint-plugin-decision.saved-answers.folder */
const FOLDER = `node_modules/.cache/${PREFIX}`;

/** @hime5 oxlint-plugin-decision.saved-answers.file */
const FILE = "answers.db";

/** @hime5 oxlint-plugin-decision.saved-answers.layout */
export const LAYOUT = 9;

export const folderIn = (cwd: string): string => `${cwd}/${FOLDER}`;

export const databaseIn = (cwd: string): string => `${folderIn(cwd)}/${FILE}`;

/** @hime5 oxlint-plugin-decision.saved-answers.saved-answer */
export interface SavedAnswer {
  readonly model: string;
  readonly answer: Answer;
}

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
  answer: Schema.fromJsonString(AnswerSchema),
});

const decodeRow = Schema.decodeUnknownOption(AnswerRow);

const fittingRow =
  (asks: ReadonlyMap<string, KeyedAsk>) =>
  (row: unknown): readonly (readonly [string, SavedAnswer])[] =>
    decodeRow(row).pipe(
      Option.filter(({ key, answer }) =>
        Option.exists(Option.fromUndefinedOr(asks.get(key)), (ask) => fits(ask, answer)),
      ),
      Option.map(({ key, model, answer }) => [key, { model, answer }] as const),
      Option.toArray,
    );

/** @internal */
export const savedFor: {
  (
    asks: readonly KeyedAsk[],
  ): (
    sql: SqlClient.SqlClient,
  ) => Effect.Effect<Readonly<Record<string, SavedAnswer>>, SqlError.SqlError>;
  (
    sql: SqlClient.SqlClient,
    asks: readonly KeyedAsk[],
  ): Effect.Effect<Readonly<Record<string, SavedAnswer>>, SqlError.SqlError>;
} = Fn.dual(DATA_FIRST_ARITY, (sql: SqlClient.SqlClient, asks: readonly KeyedAsk[]) => {
  const byKey = new Map(
    pipe(
      asks,
      Arr.map((ask) => [ask.key, ask]),
    ),
  );
  const keys = toJson(Arr.fromIterable(byKey.keys()));
  return Effect.map(
    sql`SELECT key, model, answer FROM answers WHERE key IN (SELECT value FROM json_each(${keys}))`,
    (rows) => pipe(rows, Arr.flatMap(fittingRow(byKey)), Rec.fromEntries),
  );
});
