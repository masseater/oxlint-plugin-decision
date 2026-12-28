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
import type { SettledByKey } from "#/call-worker/index.ts";
import { warnOnce } from "#/notices.ts";
import { nowMs } from "#/now-ms.ts";
import { readSaved } from "#/saved-answers/index.ts";

import { jobsFor } from "./jobs.ts";
import type { Jobs, ModelAsks } from "./jobs.ts";
import { makeLateRests } from "./late-rests.ts";
import type { Timeliness } from "./late-rests.ts";

type Job = Jobs[number];

type Settled = SettledByKey[string];

/** @hime5 oxlint-plugin-decision.settle-asks.asking-scope */
interface AskingScope {
  readonly cwd: string;
  readonly timeoutMs: number;
}

/** @hime5 oxlint-plugin-decision.settle-asks.progress */
interface Progress {
  readonly usedMs: number;
  readonly timeliness: ReadonlyMap<string, Timeliness>;
}

/** @hime5 oxlint-plugin-decision.settle-asks.asking */
interface Asking {
  readonly settle: (models: readonly ModelAsks[]) => readonly (readonly Settled[])[];
  readonly finish: () => void;
}

/** @hime5 oxlint-plugin-decision.settle-asks.in-time */
const IN_TIME: Timeliness = { kind: "in-time" };

/** @hime5 oxlint-plugin-decision.settle-asks.late-rests */
const rests = makeLateRests();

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

const lateIn = ({ asks }: Job, settled: SettledByKey): Option.Option<Timeliness> =>
  pipe(
    asks,
    Arr.findFirst(({ key }) => {
      const { [key]: one } = settled;
      if (Predicate.isUndefined(one) || one.kind !== "late") {
        return Option.none<Timeliness>();
      }
      return Option.some<Timeliness>({ kind: "late", cause: one.cause });
    }),
  );

const timelinessWith = (
  before: Progress["timeliness"],
  jobs: Jobs,
  settled: SettledByKey,
): Progress["timeliness"] => {
  const timeliness = new Map(before);
  for (const job of jobs) {
    const known = timeliness.get(job.endpoint) ?? IN_TIME;
    timeliness.set(
      job.endpoint,
      Option.getOrElse(lateIn(job, settled), () => known),
    );
  }
  return timeliness;
};

const restingOnes = (jobs: Jobs): readonly [SettledByKey, Jobs] => {
  const now = nowMs();
  const [resting, open] = Arr.partition(jobs, (job) =>
    Option.match(rests.at(job.endpoint, now), {
      onNone: () => Result.fail(job),
      onSome: (cause) => Result.succeed(unanswered(job.asks, { kind: "resting", cause })),
    }),
  );
  return [Rec.fromEntries(pipe(resting, Arr.flatMap(Rec.toEntries))), open];
};

const askWorker = (
  { cwd, timeoutMs }: AskingScope,
  progress: MutableRef.MutableRef<Progress>,
  jobs: Jobs,
): SettledByKey => {
  if (Arr.isReadonlyArrayEmpty(jobs)) {
    return {};
  }
  const { usedMs, timeliness } = MutableRef.get(progress);
  const leftMs = Num.clamp(timeoutMs - usedMs, { minimum: 0, maximum: timeoutMs });
  const { settled, troubles, tookMs } = callWorker({ cwd, leftMs, timeoutMs, jobs });
  MutableRef.set(progress, {
    usedMs: usedMs + tookMs,
    timeliness: timelinessWith(timeliness, jobs, settled),
  });
  for (const trouble of troubles) {
    warnOnce(trouble, trouble);
  }
  return settled;
};

export const startAsking = (scope: AskingScope): Asking => {
  const progress = MutableRef.make<Progress>({ usedMs: 0, timeliness: new Map() });
  return {
    settle: (models): readonly (readonly Settled[])[] => {
      const jobs = jobsFor(models);
      const asks = pipe(
        jobs,
        Arr.flatMap((job) => job.asks),
      );
      const saved = savedOnes(readSaved(scope.cwd, asks));
      const [resting, open] = restingOnes(missingJobs(jobs, saved));
      const settled = {
        ...saved,
        ...resting,
        ...askWorker(scope, progress, open),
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
      for (const [endpoint, timeliness] of MutableRef.get(progress).timeliness) {
        rests.finish({ endpoint, now, timeliness });
      }
    },
  };
};
