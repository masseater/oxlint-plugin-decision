import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { createSyncFn } from "synckit";
import type { Syncify } from "synckit";

import { messageOf, runOrElse } from "#/decision/index.ts";
import type { DecideInput, DecideResult, DecisionProvider } from "#/decision/index.ts";

/** @hime5 oxlint-plugin-decision.sync-provider.backstop-ms Longest time a lint run blocks waiting for the worker thread, so a stuck model call cannot hang it forever. */
const BACKSTOP_MS = 60_000;

/** @hime5 oxlint-plugin-decision.sync-provider.synckit-timeout Error message synckit raises when the wait for its worker expires, recognized to report a timeout. */
const SYNCKIT_TIMEOUT = "Internal error: Atomics.wait() failed: timed-out";

/** @hime5 oxlint-plugin-decision.sync-provider.built-extension File extension of the worker modules in the published build, used when the current module's own extension is unknown. */
const BUILT_EXTENSION = ".mjs";

/** @hime5 oxlint-plugin-decision.sync-provider.module-extension Matches the script extension of the current module, so the worker is loaded from source in tests and from the build when published. */
const MODULE_EXTENSION = /\.[cm]?[jt]s$/u;

type Inputs = Arr.NonEmptyReadonlyArray<DecideInput>;

type Results = Arr.NonEmptyReadonlyArray<DecideResult>;

type Worker = (inputs: Inputs) => Promise<Results>;

/** @internal */
export interface SyncProviderSetup extends Pick<
  DecisionProvider,
  "name" | "requiredEnv" | "models"
> {
  readonly worker: string;
}

/** @hime5 oxlint-plugin-decision.sync-provider.workers Synchronous wrappers already created, one per worker module, so each worker thread starts only once. */
const workers = new Map<string, Syncify<Worker>>();

const workerUrl = (worker: string): URL => {
  const extension = pipe(
    Str.match(MODULE_EXTENSION)(import.meta.url),
    Option.flatMap(Arr.head),
    Option.getOrElse(() => BUILT_EXTENSION),
  );
  return new URL(`${worker}${extension}`, import.meta.url);
};

const workerCall = (worker: string): Syncify<Worker> =>
  workers.getOrInsertComputed(worker, () =>
    createSyncFn<Worker>(workerUrl(worker), { timeout: BACKSTOP_MS }),
  );

const reasonOf = (error: unknown): string => {
  const message = messageOf(error);
  if (message === SYNCKIT_TIMEOUT) {
    return "timeout";
  }
  return `network: ${message}`;
};

const askWorker = (worker: string, inputs: Inputs): Results =>
  runOrElse(
    Effect.sync(() => workerCall(worker)(inputs)),
    (cause) =>
      pipe(
        inputs,
        Arr.map((): DecideResult => ({ ok: false, reason: reasonOf(cause) })),
      ),
  );

/** @internal */
export const syncProvider = ({ worker, ...provider }: SyncProviderSetup): DecisionProvider => ({
  ...provider,
  decide: (input) => Arr.headNonEmpty(askWorker(worker, [input])),
  decideAll: (inputs) =>
    Arr.match(inputs, { onEmpty: () => [], onNonEmpty: (some) => askWorker(worker, some) }),
});
