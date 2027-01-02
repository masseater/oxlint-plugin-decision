import { toJson } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Effect,
  Function as Fn,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { SqlClient, SqlError } from "effect/sql";

import type { KeyedAsk } from "#/ask/index.ts";
import { nowMs } from "#/now-ms.ts";

import { savedFor } from "./database.ts";
import type { SavedAnswers } from "./database.ts";
import type { Pending } from "./pending-answers.ts";

/** @hime5 oxlint-plugin-decision.claims.signal-probe */
const SIGNAL_PROBE = 0;

/** @hime5 oxlint-plugin-decision.claims.not-permitted */
const NotPermitted = Schema.Struct({ code: Schema.Literal("EPERM") });

/** @hime5 oxlint-plugin-decision.claims.owner-separator */
const OWNER_SEPARATOR = ":";

const isNotPermitted = Schema.is(NotPermitted);

export const ownerOf = (mark: string): string =>
  `${String(globalThis.process.pid)}${OWNER_SEPARATOR}${mark}`;

const keysOf = (asks: readonly KeyedAsk[]): readonly string[] =>
  pipe(
    asks,
    Arr.map(({ key }) => key),
  );

const isRunning = (pid: number): Effect.Effect<boolean> =>
  Effect.try({
    try: () => globalThis.process.kill(pid, SIGNAL_PROBE),
    catch: isNotPermitted,
  }).pipe(Effect.match({ onFailure: Fn.identity, onSuccess: Fn.identity }));

const isAlive = (owner: string): Effect.Effect<boolean> => {
  const [pid] = Str.split(owner, OWNER_SEPARATOR);
  return isRunning(Number(pid));
};

/** @hime5 oxlint-plugin-decision.claims.claim-row */
const ClaimRow = Schema.Struct({ key: Schema.String, owner: Schema.String });

const decodeClaim = Schema.decodeUnknownOption(ClaimRow);

const keep = (
  sql: SqlClient.SqlClient,
  answers: Pending["answers"],
): Effect.Effect<unknown, SqlError.SqlError> => {
  const rows = pipe(
    answers,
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

/** @hime5 oxlint-plugin-decision.claims.saving */
interface Saving {
  readonly owner: string;
  readonly pending: Pending;
}

const saveAnswersIn = Effect.fnUntraced(function* saveAnswersIn(
  sql: SqlClient.SqlClient,
  { owner, pending: { answers, done } }: Saving,
) {
  if (Arr.isReadonlyArrayNonEmpty(answers)) {
    yield* keep(sql, answers);
  }
  if (Arr.isReadonlyArrayNonEmpty(done)) {
    yield* giveBack(sql, owner, done);
  }
});

/** @internal */
export const saveAnswers =
  (saving: Saving) =>
  (sql: SqlClient.SqlClient): Effect.Effect<void, SqlError.SqlError> =>
    sql.withTransaction(saveAnswersIn(sql, saving));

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
  const running = yield* Effect.filter([...owners], isAlive, { concurrency: 1 });
  const alive = new Set(running);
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
interface Claiming extends Saving {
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
  { owner, pending, asks, holdMs }: Claiming,
) {
  yield* saveAnswersIn(sql, { owner, pending });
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
