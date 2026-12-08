import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { createSyncFn } from "synckit";
import type { Syncify } from "synckit";

import { messageOf, runOrElse } from "#/decision/index.ts";
import type { DecideInput, DecideResult, DecisionProvider } from "#/decision/index.ts";

/**
 * Longest time a lint run blocks waiting for the worker thread, so a stuck model call cannot hang
 * it forever.
 * @hime5 oxlint-plugin-decision.sync-provider.backstop-ms
 */
const BACKSTOP_MS = 60_000;

/**
 * Error message synckit raises when the wait for its worker expires, recognized to report a
 * timeout.
 * @hime5 oxlint-plugin-decision.sync-provider.synckit-timeout
 */
const SYNCKIT_TIMEOUT = "Internal error: Atomics.wait() failed: timed-out";

/**
 * File extension of the worker modules in the published build, used when the current module's own
 * extension is unknown.
 * @hime5 oxlint-plugin-decision.sync-provider.built-extension
 */
const BUILT_EXTENSION = ".mjs";

/**
 * Matches the script extension of the current module, so the worker is loaded from source in tests
 * and from the build when published.
 * @hime5 oxlint-plugin-decision.sync-provider.module-extension
 */
const MODULE_EXTENSION = /\.[cm]?[jt]s$/u;

/** Non-empty batch of decision questions sent to the worker in one call. */
type Inputs = Arr.NonEmptyReadonlyArray<DecideInput>;

/** Answers the worker returns, one per question in the batch. */
type Results = Arr.NonEmptyReadonlyArray<DecideResult>;

/** Asynchronous function the worker thread exposes, which synckit makes callable synchronously. */
type Worker = (inputs: Inputs) => Promise<Results>;

/**
 * Name, required environment and models of a decision provider, plus the worker module that does
 * its asynchronous calls.
 * @internal
 */
export interface SyncProviderSetup extends Pick<
  DecisionProvider,
  "name" | "requiredEnv" | "models"
> {
  readonly worker: string;
}

/**
 * Synchronous wrappers already created, one per worker module, so each worker thread starts only
 * once.
 * @hime5 oxlint-plugin-decision.sync-provider.workers
 */
const workers = new Map<string, Syncify<Worker>>();

/** Locates a worker module next to the current one, with the same file extension. */
const workerUrl = (worker: string): URL => {
  const extension = pipe(
    Str.match(MODULE_EXTENSION)(import.meta.url),
    Option.flatMap(Arr.head),
    Option.getOrElse(() => BUILT_EXTENSION),
  );
  return new URL(`${worker}${extension}`, import.meta.url);
};

/**
 * Returns the cached synchronous wrapper of a worker, creating it with the backstop timeout on
 * first use.
 */
const workerCall = (worker: string): Syncify<Worker> =>
  workers.getOrInsertComputed(worker, () =>
    createSyncFn<Worker>(workerUrl(worker), { timeout: BACKSTOP_MS }),
  );

/**
 * Turns a worker failure into the reason reported to the user, distinguishing a timeout from a
 * network error.
 */
const reasonOf = (error: unknown): string => {
  const message = messageOf(error);
  if (message === SYNCKIT_TIMEOUT) {
    return "timeout";
  }
  return `network: ${message}`;
};

/**
 * Sends a batch to the worker and, when it fails, answers every question with the failure reason
 * instead.
 */
const askWorker = (worker: string, inputs: Inputs): Results =>
  runOrElse(
    Effect.sync(() => workerCall(worker)(inputs)),
    (cause) =>
      pipe(
        inputs,
        Arr.map((): DecideResult => ({ ok: false, reason: reasonOf(cause) })),
      ),
  );

/**
 * Builds a decision provider that oxlint can call synchronously by running the model requests in a
 * worker thread.
 * @internal
 */
export const syncProvider = ({ worker, ...provider }: SyncProviderSetup): DecisionProvider => ({
  ...provider,
  decide: (input) => Arr.headNonEmpty(askWorker(worker, [input])),
  decideAll: (inputs) =>
    Arr.match(inputs, { onEmpty: () => [], onNonEmpty: (some) => askWorker(worker, some) }),
});
