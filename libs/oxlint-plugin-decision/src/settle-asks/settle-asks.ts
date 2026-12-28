import {
  Array as Arr,
  MutableRef,
  Number as Num,
  Option,
  Predicate,
  Record as Rec,
  Result,
  pipe,
} from "effect";

import { callWorker, savedOnes, unanswered } from "#/call-worker/index.ts";
import { warnOnce } from "#/notices.ts";
import { nowMs } from "#/now-ms.ts";
import { readSaved } from "#/saved-answers/index.ts";

import { jobsFor } from "./jobs.ts";
import type { Jobs, ModelAsks } from "./jobs.ts";
import { makeStalls } from "./stalls.ts";
import type { Ending } from "./stalls.ts";

type Job = Jobs[number];

type SettledByKey = ReturnType<typeof callWorker>["settled"];

type Settled = SettledByKey[string];

/** @hime5 oxlint-plugin-decision.settle-asks.time-limit */
interface TimeLimit {
  readonly cwd: string;
  readonly timeoutMs: number;
}

/** @hime5 oxlint-plugin-decision.settle-asks.progress */
interface Progress {
  readonly usedMs: number;
  readonly endings: ReadonlyMap<string, Ending>;
}

/** @hime5 oxlint-plugin-decision.settle-asks.asking */
interface Asking {
  readonly settle: (models: readonly ModelAsks[]) => readonly (readonly Settled[])[];
  readonly finish: () => void;
}

/** @hime5 oxlint-plugin-decision.settle-asks.in-time */
const IN_TIME: Ending = { kind: "in-time" };

/** @hime5 oxlint-plugin-decision.settle-asks.stalls */
const stalls = makeStalls();

const onceEach = (asks: Job["asks"]): Job["asks"] => {
  const byKey = new Map(
    pipe(
      asks,
      Arr.map((ask) => [ask.key, ask] as const),
    ),
  );
  return Arr.fromIterable(byKey.values());
};

const missingJobs = (jobs: Jobs, saved: SettledByKey): Jobs =>
  pipe(
    jobs,
    Arr.map((job) => ({
      ...job,
      asks: pipe(
        onceEach(job.asks),
        Arr.filter(({ key }) => !Rec.has(saved, key)),
      ),
    })),
    Arr.filter(({ asks }) => Arr.isReadonlyArrayNonEmpty(asks)),
  );

const lateIn = ({ asks }: Job, settled: SettledByKey): Option.Option<Ending> =>
  pipe(
    asks,
    Arr.findFirst(({ key }) => {
      const { [key]: one } = settled;
      if (Predicate.isUndefined(one) || one.kind !== "late") {
        return Option.none<Ending>();
      }
      return Option.some<Ending>({ kind: "late", cause: one.cause });
    }),
  );

const endingsWith = (
  before: Progress["endings"],
  jobs: Jobs,
  settled: SettledByKey,
): Progress["endings"] => {
  const endings = new Map(before);
  for (const job of jobs) {
    const known = endings.get(job.endpoint) ?? IN_TIME;
    endings.set(
      job.endpoint,
      Option.getOrElse(lateIn(job, settled), () => known),
    );
  }
  return endings;
};

const stalledOnes = (jobs: Jobs): readonly [SettledByKey, Jobs] => {
  const now = nowMs();
  const [stalled, open] = Arr.partition(jobs, (job) =>
    Option.match(stalls.at(job.endpoint, now), {
      onNone: () => Result.fail(job),
      onSome: (cause) => Result.succeed(unanswered(job.asks, { kind: "resting", cause })),
    }),
  );
  return [Rec.fromEntries(pipe(stalled, Arr.flatMap(Rec.toEntries))), open];
};

const askWorker = (
  { cwd, timeoutMs }: TimeLimit,
  progress: MutableRef.MutableRef<Progress>,
  jobs: Jobs,
): SettledByKey => {
  if (Arr.isReadonlyArrayEmpty(jobs)) {
    return {};
  }
  const { usedMs, endings } = MutableRef.get(progress);
  const leftMs = Num.clamp(timeoutMs - usedMs, { minimum: 0, maximum: timeoutMs });
  const { settled, troubles, tookMs } = callWorker({ cwd, leftMs, timeoutMs, jobs });
  MutableRef.set(progress, {
    usedMs: usedMs + tookMs,
    endings: endingsWith(endings, jobs, settled),
  });
  for (const trouble of troubles) {
    warnOnce(trouble, trouble);
  }
  return settled;
};

export const startAsking = (limit: TimeLimit): Asking => {
  const progress = MutableRef.make<Progress>({ usedMs: 0, endings: new Map() });
  return {
    settle: (models): readonly (readonly Settled[])[] => {
      const jobs = jobsFor(models);
      const asks = pipe(
        jobs,
        Arr.flatMap((job) => job.asks),
      );
      const saved = savedOnes(readSaved(limit.cwd, asks));
      const [stalled, open] = stalledOnes(missingJobs(jobs, saved));
      const settled = {
        ...unanswered(asks, { kind: "failed", cause: { kind: "no-reply" } }),
        ...saved,
        ...stalled,
        ...askWorker(limit, progress, open),
      };
      return pipe(
        jobs,
        Arr.map((job) =>
          pipe(
            job.asks,
            Arr.map(({ key }) => Option.getOrThrow(Rec.get(settled, key))),
          ),
        ),
      );
    },
    finish: (): void => {
      const now = nowMs();
      for (const [endpoint, ending] of MutableRef.get(progress).endings) {
        stalls.finish({ endpoint, now, ending });
      }
    },
  };
};
