import { layerDigest } from "@effect/platform-node-shared/NodeCrypto";
import { reasonOf } from "@r_masseater/quinvaro";
import { Effect } from "effect";

import { keyedAsks } from "#/ask/index.ts";
import type { Ask } from "#/ask/index.ts";
import type { JobsCall } from "#/call-worker/index.ts";
import { optionsError } from "#/options-error.ts";
import type { ModelRef } from "#/providers/index.ts";

/** @hime5 oxlint-plugin-decision.jobs.model-asks */
export interface ModelAsks {
  readonly model: ModelRef;
  readonly asks: readonly Ask[];
}

export type Jobs = JobsCall["jobs"];

const jobFor = Effect.fnUntraced(function* jobFor({ model: { provider, model }, asks }: ModelAsks) {
  const endpoint = yield* provider.endpoint;
  const keyed = yield* keyedAsks({ endpoint, model }, asks);
  return { provider: provider.name, endpoint, model, asks: keyed };
});

export const jobsFor = (models: readonly ModelAsks[]): Effect.Effect<Jobs> =>
  Effect.forEach(models, jobFor, { concurrency: 1 }).pipe(
    Effect.mapError((failure) => optionsError(reasonOf(failure))),
    Effect.provide([layerDigest]),
    Effect.orDie,
  );
