import { layerDigest } from "@effect/platform-node-shared/NodeCrypto";
import { reasonOf, toJson } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Cause,
  Effect,
  Exit,
  Function as Fn,
  ManagedRuntime,
  Option,
  pipe,
} from "effect";
import { Digest } from "effect/crypto";

import { ALONE, optionsError, questionAt } from "#/decision/index.ts";
import type { Ask, Job, ModelRef } from "#/decision/index.ts";

/** @hime5 oxlint-plugin-decision.keys.model-asks */
export interface ModelAsks {
  readonly model: ModelRef;
  readonly asks: readonly Ask[];
}

/** @hime5 oxlint-plugin-decision.keys.digests */
const digests = ManagedRuntime.make(layerDigest);

/** @hime5 oxlint-plugin-decision.keys.encoder */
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

const jobFor = Effect.fnUntraced(function* jobFor({ model: { provider, model }, asks }: ModelAsks) {
  const endpoint = yield* provider.endpoint;
  const contexts = yield* contextDigests(asks);
  const keyed = yield* Effect.forEach(
    asks,
    (ask) => {
      const context = Option.fromUndefinedOr(ask.context).pipe(
        Option.map((text) => contexts.get(text)),
        Option.getOrNull,
      );
      const identity = toJson([endpoint, model, ask.snippet, context, questionAt(ask, ALONE)]);
      return Effect.map(digestOf(identity), (key) => ({ ...ask, key }));
    },
    { concurrency: 1 },
  );
  return { provider: provider.name, endpoint, model, asks: keyed } satisfies Job;
});

const refuse = (cause: Cause.Cause<unknown>): never => {
  throw optionsError(cause.pipe(Cause.squash, reasonOf));
};

export const jobsFor = (models: readonly ModelAsks[]): readonly Job[] =>
  Exit.match(digests.runSyncExit(Effect.forEach(models, jobFor, { concurrency: 1 })), {
    onSuccess: Fn.identity,
    onFailure: refuse,
  });
