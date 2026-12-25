import { toJson } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Effect,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { SqlClient, SqlError } from "effect/sql";

import { nowMs } from "#/decision/index.ts";
import type { KeyedAsk } from "#/decision/index.ts";
import { savedFor } from "#/saved-answers/index.ts";
import type { SavedAnswer } from "#/saved-answers/index.ts";

/** @hime5 oxlint-plugin-decision.claims.signal-probe */
const SIGNAL_PROBE = 0;

/** @hime5 oxlint-plugin-decision.claims.not-permitted */
const NOT_PERMITTED = "EPERM";

/** @hime5 oxlint-plugin-decision.claims.owner-separator */
const OWNER_SEPARATOR = ":";

/** @hime5 oxlint-plugin-decision.claims.saved-answers */
export type SavedAnswers = Readonly<Record<string, SavedAnswer>>;

export const ownerOf = (mark: string): string =>
  `${String(globalThis.process.pid)}${OWNER_SEPARATOR}${mark}`;

export const keysOf = (asks: readonly KeyedAsk[]): readonly string[] =>
  pipe(
    asks,
    Arr.map(({ key }) => key),
  );

const isRunning = (pid: number): boolean => {
  try {
    return globalThis.process.kill(pid, SIGNAL_PROBE);
  } catch (error) {
    return Predicate.hasProperty(error, "code") && error.code === NOT_PERMITTED;
  }
};

const isAlive = (owner: string): boolean => {
  const [pid] = Str.split(owner, OWNER_SEPARATOR);
  return isRunning(Number(pid));
};

/** @hime5 oxlint-plugin-decision.claims.claim-row */
const ClaimRow = Schema.Struct({ key: Schema.String, owner: Schema.String });

const decodeClaim = Schema.decodeUnknownOption(ClaimRow);

const keep = (
  sql: SqlClient.SqlClient,
  answers: SavedAnswers,
): Effect.Effect<unknown, SqlError.SqlError> => {
  const rows = pipe(
    Rec.toEntries(answers),
    Arr.map(([key, { model, answer }]) => [key, model, toJson(answer)]),
  );
  return sql`INSERT OR REPLACE INTO answers (key, model, answer) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]') FROM json_each(${toJson(rows)})`;
};

const giveBack = (
  sql: SqlClient.SqlClient,
  owner: string,
  keys: readonly string[],
): Effect.Effect<unknown, SqlError.SqlError> =>
  sql`DELETE FROM asking WHERE owner = ${owner} AND key IN (SELECT value FROM json_each(${toJson(keys)}))`;

/** @hime5 oxlint-plugin-decision.claims.settling */
export interface Settling {
  readonly owner: string;
  readonly answers: SavedAnswers;
  readonly done: readonly string[];
}

const settleIn = Effect.fnUntraced(function* settleIn(
  sql: SqlClient.SqlClient,
  { owner, answers, done }: Settling,
) {
  if (!Rec.isEmptyReadonlyRecord(answers)) {
    yield* keep(sql, answers);
  }
  yield* giveBack(sql, owner, done);
});

/** @internal */
export const settle =
  (settling: Settling) =>
  (sql: SqlClient.SqlClient): Effect.Effect<void, SqlError.SqlError> =>
    sql.withTransaction(settleIn(sql, settling));

const heldByOthers = Effect.fnUntraced(function* heldByOthers(
  sql: SqlClient.SqlClient,
  owner: string,
  keys: readonly string[],
) {
  yield* sql`DELETE FROM asking WHERE until <= ${nowMs()}`;
  const rows =
    yield* sql`SELECT key, owner FROM asking WHERE owner <> ${owner} AND key IN (SELECT value FROM json_each(${toJson(keys)}))`;
  const claims = pipe(
    rows,
    Arr.map((row) => decodeClaim(row)),
    Arr.getSomes,
  );
  const owners = new Set(
    pipe(
      claims,
      Arr.map((one) => one.owner),
    ),
  );
  const alive = new Set(pipe([...owners], Arr.filter(isAlive)));
  const held = pipe(
    claims,
    Arr.filter((one) => alive.has(one.owner)),
  );
  return new Set(
    pipe(
      held,
      Arr.map(({ key }) => key),
    ),
  );
});

/** @hime5 oxlint-plugin-decision.claims.claiming */
export interface Claiming {
  readonly owner: string;
  readonly unsaved: SavedAnswers;
  readonly asks: readonly KeyedAsk[];
  readonly holdMs: number;
}

/** @hime5 oxlint-plugin-decision.claims.claimed */
export interface Claimed {
  readonly saved: SavedAnswers;
  readonly mine: readonly KeyedAsk[];
  readonly others: readonly KeyedAsk[];
}

const claimIn = Effect.fnUntraced(function* claimIn(
  sql: SqlClient.SqlClient,
  { owner, unsaved, asks, holdMs }: Claiming,
) {
  if (!Rec.isEmptyReadonlyRecord(unsaved)) {
    yield* settleIn(sql, { owner, answers: unsaved, done: Rec.keys(unsaved) });
  }
  const saved = yield* savedFor(sql, asks);
  const missing = pipe(
    asks,
    Arr.filter(({ key }) => !Rec.has(saved, key)),
  );
  const held = yield* heldByOthers(sql, owner, keysOf(missing));
  const mine = pipe(
    missing,
    Arr.filter(({ key }) => !held.has(key)),
  );
  const others = pipe(
    missing,
    Arr.filter(({ key }) => held.has(key)),
  );
  yield* sql`INSERT OR REPLACE INTO asking (key, owner, until) SELECT value, ${owner}, ${nowMs() + holdMs} FROM json_each(${toJson(keysOf(mine))})`;
  return { saved, mine, others } satisfies Claimed;
});

/** @internal */
export const claim =
  (claiming: Claiming) =>
  (sql: SqlClient.SqlClient): Effect.Effect<Claimed, SqlError.SqlError> =>
    sql.withTransaction(claimIn(sql, claiming));
