import { Array as Arr, Function as Fn, MutableRef, Option, Record as Rec, pipe } from "effect";

import { callWorker } from "#/call-worker.ts";
import { warnOnce } from "#/decision/index.ts";
import type { Job, KeyedAsk, Settled } from "#/decision/index.ts";
import { readSaved } from "#/saved-answers/index.ts";
import type { SavedAnswer } from "#/saved-answers/index.ts";

import { jobsFor } from "./keys.ts";
import type { ModelAsks } from "./keys.ts";

/** @hime5 oxlint-plugin-decision.settle-asks.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 oxlint-plugin-decision.settle-asks.halves */
const HALVES = 2;

/** @hime5 oxlint-plugin-decision.settle-asks.nothing-used */
const NOTHING_USED = 0;

/** @hime5 oxlint-plugin-decision.settle-asks.time-limit */
interface TimeLimit {
  readonly cwd: string;
  readonly timeoutMs: number;
}

/** @hime5 oxlint-plugin-decision.settle-asks.asking */
export interface Asking extends TimeLimit {
  readonly usedMs: MutableRef.MutableRef<number>;
}

export const startAsking = (limit: TimeLimit): Asking => ({
  ...limit,
  usedMs: MutableRef.make(NOTHING_USED),
});

/** @hime5 oxlint-plugin-decision.settle-asks.settled-by-key */
type SettledByKey = Readonly<Record<string, Settled>>;

const savedOnes = (saved: Readonly<Record<string, SavedAnswer>>): SettledByKey =>
  pipe(
    saved,
    Rec.map(({ model, answer }): Settled => ({ ok: true, answer, model, cached: true })),
  );

const uniqueByKey = (asks: readonly KeyedAsk[]): readonly KeyedAsk[] => {
  const byKey = pipe(
    asks,
    Arr.map((ask) => [ask.key, ask] as const),
  );
  return [...new Map(byKey).values()];
};

const missingJobs = (jobs: readonly Job[], saved: SettledByKey): readonly Job[] =>
  pipe(
    jobs,
    Arr.map((job) => ({
      ...job,
      asks: pipe(
        uniqueByKey(job.asks),
        Arr.filter(({ key }) => !Rec.has(saved, key)),
      ),
    })),
    Arr.filter(({ asks }) => Arr.isReadonlyArrayNonEmpty(asks)),
  );

const askedOnes = ({ cwd, timeoutMs, usedMs }: Asking, jobs: readonly Job[]): SettledByKey => {
  if (!Arr.isReadonlyArrayNonEmpty(jobs)) {
    return {};
  }
  const leftMs = Math.max(NOTHING_USED, timeoutMs - MutableRef.get(usedMs));
  const { settled, troubles, tookMs } = callWorker(
    { kind: "jobs", cwd, leftMs, holdMs: timeoutMs / HALVES, jobs },
    timeoutMs,
  );
  MutableRef.update(usedMs, (used) => used + tookMs);
  for (const trouble of troubles) {
    warnOnce(trouble, trouble);
  }
  return settled;
};

export const settleAsks: {
  (models: readonly ModelAsks[]): (asking: Asking) => readonly (readonly Settled[])[];
  (asking: Asking, models: readonly ModelAsks[]): readonly (readonly Settled[])[];
} = Fn.dual(
  DATA_FIRST_ARITY,
  (asking: Asking, models: readonly ModelAsks[]): readonly (readonly Settled[])[] => {
    const jobs = jobsFor(models);
    const asks = pipe(
      jobs,
      Arr.flatMap((job) => job.asks),
    );
    const saved = savedOnes(readSaved(asking.cwd, asks));
    const settled = { ...saved, ...askedOnes(asking, missingJobs(jobs, saved)) };
    return pipe(
      jobs,
      Arr.map((job) =>
        pipe(
          job.asks,
          Arr.map(({ key }) =>
            Option.getOrElse(Rec.get(settled, key), (): Settled => ({
              ok: false,
              reason: "the worker gave no answer",
            })),
          ),
        ),
      ),
    );
  },
);
