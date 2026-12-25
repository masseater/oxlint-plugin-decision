import { once, reasonOf as messageOf } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Effect,
  Function as Fn,
  MutableRef,
  Option,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { startWorkerThread } from "synckit";

import { nowMs, runOrElse } from "#/decision/index.ts";
import type { JobsMessage, Settled, WorkerMessage, WorkerReply } from "#/decision/index.ts";
import { closeReaders } from "#/saved-answers/index.ts";

/** @hime5 oxlint-plugin-decision.call-worker.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 oxlint-plugin-decision.call-worker.margin-ms */
const MARGIN_MS = 30_000;

/** @hime5 oxlint-plugin-decision.call-worker.rest-ms */
const REST_MS = 60_000;

/** @hime5 oxlint-plugin-decision.call-worker.synckit-timeout */
const SYNCKIT_TIMEOUT = "Internal error: Atomics.wait() failed: timed-out";

/** @hime5 oxlint-plugin-decision.call-worker.worker */
const WORKER = "worker";

/** @hime5 oxlint-plugin-decision.call-worker.built-extension */
const BUILT_EXTENSION = ".mjs";

/** @hime5 oxlint-plugin-decision.call-worker.module-extensions */
const MODULE_EXTENSIONS: readonly string[] = [".ts", ".mts", ".cts", ".js", ".mjs", ".cjs"];

/** @hime5 oxlint-plugin-decision.call-worker.bridge */
interface Bridge {
  readonly call: (message: WorkerMessage) => WorkerReply;
  readonly answered: MutableRef.MutableRef<boolean>;
}

/** @hime5 oxlint-plugin-decision.call-worker.outage */
interface Outage {
  readonly reason: string;
  readonly until: number;
}

/** @hime5 oxlint-plugin-decision.call-worker.bridges */
const bridges = new Map<number, Bridge>();

/** @hime5 oxlint-plugin-decision.call-worker.outages */
const outages = new Map<number, Outage>();

/** @internal */
export const backstopOf = (timeoutMs: number): number => timeoutMs + MARGIN_MS;

const workerPath = (): string => {
  const { dirname, filename } = import.meta;
  const extension = pipe(
    MODULE_EXTENSIONS,
    Arr.findFirst((ext) => Str.endsWith(ext)(filename)),
    Option.getOrElse(() => BUILT_EXTENSION),
  );
  return `${dirname}/${WORKER}${extension}`;
};

const closeBridge = ({ call, answered }: Bridge): void => {
  if (MutableRef.get(answered)) {
    runOrElse(
      Effect.sync(() => {
        call({ kind: "close" });
      }),
      Fn.constVoid,
    );
  }
};

const closeEverything = (): void => {
  closeReaders();
  for (const bridge of bridges.values()) {
    closeBridge(bridge);
  }
};

/** @hime5 oxlint-plugin-decision.call-worker.close-at-exit */
const closeAtExit = once(() => globalThis.process.once("exit", closeEverything));

const bridgeFor = (backstop: number): Bridge =>
  bridges.getOrInsertComputed(backstop, () => {
    closeAtExit();
    const call = startWorkerThread<(message: WorkerMessage) => WorkerReply>(workerPath(), {
      timeout: backstop,
    });
    return { call, answered: MutableRef.make(false) };
  });

const reasonOf = (thrown: unknown): string => {
  const message = messageOf(thrown);
  if (message === SYNCKIT_TIMEOUT) {
    return "timeout";
  }
  return `the worker failed: ${message}`;
};

const unsettled = ({ jobs, leftMs }: JobsMessage, reason: string): WorkerReply => ({
  settled: Rec.fromEntries(
    pipe(
      jobs,
      Arr.flatMap(({ asks }) => asks),
      Arr.map(({ key }): readonly [string, Settled] => [key, { ok: false, reason }]),
    ),
  ),
  troubles: [],
  tookMs: leftMs,
});

const hasAnswered = (backstop: number): boolean =>
  Option.exists(Option.fromUndefinedOr(bridges.get(backstop)), ({ answered }) =>
    MutableRef.get(answered),
  );

const lost =
  (message: JobsMessage, backstop: number) =>
  (thrown: unknown): WorkerReply => {
    const reason = reasonOf(thrown);
    if (messageOf(thrown) !== SYNCKIT_TIMEOUT) {
      if (!hasAnswered(backstop)) {
        outages.set(backstop, { reason, until: nowMs() + REST_MS });
      }
      bridges.delete(backstop);
    }
    return unsettled(message, reason);
  };

export const callWorker: {
  (timeoutMs: number): (message: JobsMessage) => WorkerReply;
  (message: JobsMessage, timeoutMs: number): WorkerReply;
} = Fn.dual(DATA_FIRST_ARITY, (message: JobsMessage, timeoutMs: number): WorkerReply => {
  const backstop = backstopOf(timeoutMs);
  const outage = Option.fromUndefinedOr(outages.get(backstop)).pipe(
    Option.filter(({ until }) => nowMs() < until),
  );
  if (Option.isSome(outage)) {
    return unsettled(message, outage.value.reason);
  }
  return runOrElse(
    Effect.sync(() => {
      const bridge = bridgeFor(backstop);
      const reply = bridge.call(message);
      MutableRef.set(bridge.answered, true);
      return reply;
    }),
    lost(message, backstop),
  );
});
