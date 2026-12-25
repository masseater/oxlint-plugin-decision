import {
  Array as Arr,
  Function as Fn,
  MutableRef,
  Option,
  Record as Rec,
  Result,
  pipe,
} from "effect";

import { callWorker } from "#/call-worker.ts";
import { nowMs, warnOnce } from "#/decision/index.ts";
import type { Job, KeyedAsk, Settled } from "#/decision/index.ts";
import { readSaved } from "#/saved-answers/index.ts";
import type { SavedAnswer } from "#/saved-answers/index.ts";

import { jobsFor } from "./keys.ts";
import type { ModelAsks } from "./keys.ts";
import { makeStalls } from "./stalls.ts";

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

/** @hime5 oxlint-plugin-decision.settle-asks.late-at */
type LateAt = ReadonlyMap<string, Option.Option<string>>;

/** @hime5 oxlint-plugin-decision.settle-asks.asking */
export interface Asking extends TimeLimit {
  readonly usedMs: MutableRef.MutableRef<number>;
  readonly lateAt: MutableRef.MutableRef<LateAt>;
}

/** @hime5 oxlint-plugin-decision.settle-asks.stalls */
const stalls = makeStalls();

export const startAsking = (limit: TimeLimit): Asking => ({
  ...limit,
  usedMs: MutableRef.make(NOTHING_USED),
  lateAt: MutableRef.make<LateAt>(new Map()),
});

export const finishAsking = ({ lateAt }: Asking): void => {
  const now = nowMs();
  for (const [endpoint, late] of MutableRef.get(lateAt)) {
    stalls.finish({ endpoint, now, late });
  }
};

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

const lateReasonOf = (settled: Settled): Option.Option<string> => {
  if (settled.ok || !settled.late) {
    return Option.none();
  }
  return Option.some(settled.reason);
};

const lateIn = ({ asks }: Job, settled: SettledByKey): Option.Option<string> =>
  pipe(
    asks,
    Arr.findFirst(({ key }) => Option.flatMap(Rec.get(settled, key), lateReasonOf)),
  );

const noteLate = ({ lateAt }: Asking, jobs: readonly Job[], settled: SettledByKey): void => {
  MutableRef.update(lateAt, (before) =>
    Arr.reduce(jobs, before, (noted, job) => {
      const late = Option.orElse(lateIn(job, settled), () =>
        Option.flatten(Option.fromUndefinedOr(noted.get(job.endpoint))),
      );
      return new Map([...noted, [job.endpoint, late]]);
    }),
  );
};

const stalledOnes = (jobs: readonly Job[]): readonly [SettledByKey, readonly Job[]] => {
  const now = nowMs();
  const [stalled, open] = Arr.partition(jobs, (job) =>
    Option.match(stalls.at(job.endpoint, now), {
      onNone: () => Result.fail(job),
      onSome: (reason) => Result.succeed({ reason, asks: job.asks }),
    }),
  );
  const settled = pipe(
    stalled,
    Arr.flatMap(({ reason, asks }) =>
      pipe(
        asks,
        Arr.map(({ key }): readonly [string, Settled] => [key, { ok: false, reason, late: false }]),
      ),
    ),
    Rec.fromEntries,
  );
  return [settled, open];
};

const warnAboutAll = (troubles: readonly string[]): void => {
  for (const trouble of troubles) {
    warnOnce(trouble, trouble);
  }
};

const askedOnes = (asking: Asking, jobs: readonly Job[]): SettledByKey => {
  if (!Arr.isReadonlyArrayNonEmpty(jobs)) {
    return {};
  }
  const { cwd, timeoutMs, usedMs } = asking;
  const leftMs = Math.max(NOTHING_USED, timeoutMs - MutableRef.get(usedMs));
  const { settled, troubles, tookMs } = callWorker(
    { kind: "jobs", cwd, leftMs, holdMs: timeoutMs / HALVES, jobs },
    timeoutMs,
  );
  MutableRef.update(usedMs, (used) => used + tookMs);
  warnAboutAll(troubles);
  noteLate(asking, jobs, settled);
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
    const [stalled, open] = stalledOnes(missingJobs(jobs, saved));
    const settled = { ...saved, ...stalled, ...askedOnes(asking, open) };
    return pipe(
      jobs,
      Arr.map((job) =>
        pipe(
          job.asks,
          Arr.map(({ key }) =>
            Option.getOrElse(Rec.get(settled, key), (): Settled => ({
              ok: false,
              reason: "the worker gave no answer",
              late: false,
            })),
          ),
        ),
      ),
    );
  },
);
