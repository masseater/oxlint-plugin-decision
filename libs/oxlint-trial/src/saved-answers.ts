import { SqliteClient } from "@effect/sql-sqlite-node";
import { toJson } from "@r_masseater/quinvaro";
import { Context, Effect, Layer } from "effect";

/** @hime5 oxlint-trial.saved-answers.place */
interface AnswersPlace {
  readonly folder: string;
  readonly file: string;
}

export const savedAnswersIn = (cwd: string): AnswersPlace => {
  const folder = `${cwd}/node_modules/.cache/oxlint-plugin-decision`;
  return { folder, file: `${folder}/answers.db` };
};

const connect = Effect.fn(function* connect(cwd: string) {
  const context = yield* Layer.build(SqliteClient.layer({ filename: savedAnswersIn(cwd).file }));
  return Context.get(context, SqliteClient.SqliteClient);
});

export const replaceAnswers = (
  cwd: string,
  type: "noul" | "choice",
  answer: object,
): Effect.Effect<number> =>
  Effect.gen(function* replace() {
    const sql = yield* connect(cwd);
    const { length } =
      yield* sql`UPDATE answers SET answer = ${toJson(answer)} WHERE json_extract(answer, '$.type') = ${type} RETURNING key`;
    return length;
  }).pipe(Effect.scoped, Effect.orDie);

export const labelAnotherLayout = (cwd: string): Effect.Effect<void> =>
  connect(cwd).pipe(
    Effect.flatMap((sql) => sql`PRAGMA user_version = 1`),
    Effect.asVoid,
    Effect.scoped,
    Effect.orDie,
  );

export const whileLocked = <Value, Failure, Needs>(
  cwd: string,
  work: Effect.Effect<Value, Failure, Needs>,
): Effect.Effect<Value, never, Needs> =>
  Effect.gen(function* lock() {
    const sql = yield* connect(cwd);
    return yield* sql.withTransaction(work);
  }).pipe(Effect.scoped, Effect.orDie);
