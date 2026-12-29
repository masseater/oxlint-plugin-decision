import { SqliteClient } from "@effect/sql-sqlite-node";
import { toJson } from "@r_masseater/quinvaro";
import { Context, Effect, Layer } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

/** @hime5 oxlint-trial.saved-answers.place */
interface AnswersPlace {
  readonly folder: string;
  readonly file: string;
}

export const savedAnswersIn = (cwd: string): AnswersPlace => {
  const folder = `${cwd}/node_modules/.cache/oxlint-plugin-decision`;
  return { folder, file: `${folder}/answers-10.db` };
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

export const refuseSharedMemory = Effect.fn(function* refuseSharedMemory(cwd: string) {
  const memory = `${savedAnswersIn(cwd).file}-shm`;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  yield* spawner.string(ChildProcess.make("mkfifo", [memory])).pipe(Effect.orDie);
  return memory;
});

export const whileLocked = <Value, Failure, Needs>(
  cwd: string,
  work: Effect.Effect<Value, Failure, Needs>,
): Effect.Effect<Value, never, Needs> =>
  Effect.gen(function* lock() {
    const sql = yield* connect(cwd);
    return yield* sql.withTransaction(work);
  }).pipe(Effect.scoped, Effect.orDie);
