import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Option, pipe } from "effect";
import { Digest } from "effect/crypto";

import { questionAt } from "./question.ts";
import type { Ask } from "./question.ts";

/** @hime5 oxlint-plugin-decision.key.asked-model */
interface AskedModel {
  readonly endpoint: string;
  readonly model: string;
}

/** @hime5 oxlint-plugin-decision.key.keyed-ask */
export interface KeyedAsk extends Ask {
  readonly key: string;
}

/** @hime5 oxlint-plugin-decision.key.encoder */
const encoder = new TextEncoder();

const digestOf = Effect.fnUntraced(function* digestOf(text: string) {
  const digest = yield* Digest.Digest;
  return yield* digest.digestHex(Digest.sha256, encoder.encode(text));
});

const contextDigests = Effect.fnUntraced(function* contextDigests(asks: readonly Ask[]) {
  const contexts = pipe(
    asks,
    Arr.map(({ context }) => Option.fromUndefinedOr(context)),
    Arr.getSomes,
  );
  const known = yield* Effect.forEach(
    new Set(contexts),
    (context) => Effect.map(digestOf(context), (digest) => [context, digest] as const),
    { concurrency: 1 },
  );
  return new Map(known);
});

/** @internal */
export const keyedAsks = Effect.fnUntraced(function* keyedAsks(
  { endpoint, model }: AskedModel,
  asks: readonly Ask[],
) {
  const contexts = yield* contextDigests(asks);
  const keyed: readonly KeyedAsk[] = yield* Effect.forEach(
    asks,
    (ask) => {
      const context = Option.fromUndefinedOr(ask.context).pipe(
        Option.map((text) => contexts.get(text)),
        Option.getOrNull,
      );
      const identity = toJson([endpoint, model, ask.snippet, context, questionAt(ask)]);
      return Effect.map(digestOf(identity), (key) => ({ ...ask, key }));
    },
    { concurrency: 1 },
  );
  return keyed;
});
