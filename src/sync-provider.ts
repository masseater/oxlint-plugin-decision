import { reasonOf as messageOf } from "@r_masseater/quinvaro/cause";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { createSyncFn } from "synckit";
import type { Syncify } from "synckit";

import { runOrElse } from "#/decision/index.ts";
import type { DecideInput, DecideResult, DecisionProvider } from "#/decision/index.ts";

/** @hime5 oxlint-plugin-decision.sync-provider.backstop-ms */
const BACKSTOP_MS = 60_000;

/** @hime5 oxlint-plugin-decision.sync-provider.synckit-timeout */
const SYNCKIT_TIMEOUT = "Internal error: Atomics.wait() failed: timed-out";

/** @hime5 oxlint-plugin-decision.sync-provider.built-extension */
const BUILT_EXTENSION = ".mjs";

/** @hime5 oxlint-plugin-decision.sync-provider.module-extension */
const MODULE_EXTENSIONS: readonly string[] = [".ts", ".mts", ".cts", ".js", ".mjs", ".cjs"];

/** @hime5 oxlint-plugin-decision.sync-provider.inputs */
type Inputs = Arr.NonEmptyReadonlyArray<DecideInput>;

/** @hime5 oxlint-plugin-decision.sync-provider.results */
type Results = Arr.NonEmptyReadonlyArray<DecideResult>;

/** @hime5 oxlint-plugin-decision.sync-provider.worker */
type Worker = (inputs: Inputs) => Promise<Results>;

/**
 * @hime5 oxlint-plugin-decision.sync-provider.sync-provider-setup
 * @internal
 */
export interface SyncProviderSetup extends Pick<
  DecisionProvider,
  "name" | "requiredEnv" | "models"
> {
  readonly worker: string;
}

/** @hime5 oxlint-plugin-decision.sync-provider.workers */
const workers = new Map<string, Syncify<Worker>>();

const workerUrl = (worker: string): URL => {
  const { pathname } = new URL(import.meta.url);
  const extension = pipe(
    MODULE_EXTENSIONS,
    Arr.findFirst((ext) => Str.endsWith(ext)(pathname)),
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
