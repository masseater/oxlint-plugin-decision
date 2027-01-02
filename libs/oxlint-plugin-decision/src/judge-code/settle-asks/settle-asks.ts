import {
  Array as Arr,
  Effect,
  MutableRef,
  Number as Num,
  Option,
  Record as Rec,
  Result,
  pipe,
} from "effect";

import { callWorker, savedOnes, unanswered } from "#/call-worker/index.ts";
import type { SettledByKey } from "#/call-worker/index.ts";
import { warnOfTroubles } from "#/notices.ts";
import { nowMs } from "#/now-ms.ts";
import { readSaved } from "#/saved-answers/index.ts";

import { jobsFor } from "./jobs.ts";
import type { Jobs, ModelAsks } from "./jobs.ts";
import { makeLateRests } from "./late-rests.ts";
import type { LateRests, Timeliness } from "./late-rests.ts";

type Job = Jobs[number];

type Settled = SettledByKey[string];

/** @hime5 oxlint-plugin-decision.settle-asks.asking-scope */
interface AskingScope {
  readonly cwd: string;
  readonly timeoutMs: number;
  readonly linted: string;
}

/** @hime5 oxlint-plugin-decision.settle-asks.settled-job */
interface SettledJob {
  readonly job: Job;
  readonly settled: readonly Settled[];
}

/** @hime5 oxlint-plugin-decision.settle-asks.progress */
interface Progress {
  readonly usedMs: number;
  readonly settledJobs: readonly SettledJob[];
}

/** @hime5 oxlint-plugin-decision.settle-asks.asking */
interface Asking {
  readonly settle: (models: readonly ModelAsks[]) => Effect.Effect<readonly (readonly Settled[])[]>;
  readonly finish: Effect.Effect<void>;
}

/** @hime5 oxlint-plugin-decision.settle-asks.in-time */
const IN_TIME: Timeliness = { kind: "in-time" };

/** @hime5 oxlint-plugin-decision.settle-asks.rest-ms */
const REST_MS = { unreachable: 60_000, silent: 600_000 };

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

type NoAnswer = Exclude<Settled, { readonly kind: "answered" }>;

/** @hime5 oxlint-plugin-decision.settle-asks.source */
interface Source {
  readonly nameIn: (job: Job) => string;
  readonly isLate: (noAnswer: NoAnswer) => boolean;
  readonly rests: LateRests;
}

const isUnreachable = ({ cause }: NoAnswer): boolean => cause.kind === "network";

/** @hime5 oxlint-plugin-decision.settle-asks.sources */
const SOURCES: readonly Source[] = [
  {
    nameIn: ({ endpoint }) => endpoint,
    isLate: isUnreachable,
    rests: makeLateRests(REST_MS.unreachable),
  },
  {
    nameIn: ({ endpoint, model }) => `${endpoint} ${model}`,
    isLate: (noAnswer) => noAnswer.kind === "late" && !isUnreachable(noAnswer),
    rests: makeLateRests(REST_MS.silent),
  },
];

const settledAsks = ({ asks }: Job, settled: SettledByKey): readonly Settled[] =>
  pipe(
    asks,
    Arr.map(({ key }) => Option.getOrThrow(Rec.get(settled, key))),
  );

const timelinessOf = (settled: readonly Settled[], isLate: Source["isLate"]): Timeliness => {
  const noAnswers = pipe(
    settled,
    Arr.filter((one) => one.kind !== "answered"),
  );
  if (noAnswers.length < settled.length) {
    return IN_TIME;
  }
  return pipe(
    noAnswers,
    Arr.findFirst(isLate),
    Option.match({
      onNone: () => IN_TIME,
      onSome: ({ cause }): Timeliness => ({ kind: "late", cause }),
    }),
  );
};

const restAfter = (linted: string, settledJobs: Progress["settledJobs"]): Effect.Effect<void> =>
  Effect.sync(() => {
    const now = nowMs();
    for (const { nameIn, isLate, rests } of SOURCES) {
      const bySource = Arr.groupBy(settledJobs, ({ job }) => nameIn(job));
      for (const [source, jobs] of Rec.toEntries(bySource)) {
        const settled = pipe(
          jobs,
          Arr.flatMap((one) => one.settled),
        );
        rests.finish({ source, linted, now, timeliness: timelinessOf(settled, isLate) });
      }
    }
  });

const restOf = (job: Job, now: number): ReturnType<LateRests["at"]> =>
  pipe(
    SOURCES,
    Arr.findFirst(({ nameIn, rests }) => rests.at(nameIn(job), now)),
  );

const restingOnes = (jobs: Jobs): readonly [SettledByKey, Jobs] => {
  const now = nowMs();
  const [resting, open] = Arr.partition(jobs, (job) =>
    Option.match(restOf(job, now), {
      onNone: () => Result.fail(job),
      onSome: (cause) => Result.succeed(unanswered(job.asks, { kind: "failed", cause })),
    }),
  );
  return [Rec.fromEntries(pipe(resting, Arr.flatMap(Rec.toEntries))), open];
};

const askWorker = Effect.fn(function* askWorker(
  { cwd, timeoutMs }: AskingScope,
  progress: MutableRef.MutableRef<Progress>,
  jobs: Jobs,
) {
  if (Arr.isReadonlyArrayEmpty(jobs)) {
    return {};
  }
  const { usedMs, settledJobs } = MutableRef.get(progress);
  const leftMs = Num.clamp(timeoutMs - usedMs, { minimum: 0, maximum: timeoutMs });
  const { settled, troubles, tookMs } = yield* callWorker({ cwd, leftMs, timeoutMs, jobs });
  MutableRef.set(progress, {
    usedMs: usedMs + tookMs,
    settledJobs: [
      ...settledJobs,
      ...pipe(
        jobs,
        Arr.map((job) => ({ job, settled: settledAsks(job, settled) })),
      ),
    ],
  });
  yield* warnOfTroubles(troubles);
  return settled;
});

export const startAsking = (scope: AskingScope): Asking => {
  const progress = MutableRef.make<Progress>({ usedMs: 0, settledJobs: [] });
  return {
    settle: Effect.fn(function* settle(models) {
      const jobs = yield* jobsFor(models);
      const asks = pipe(
        jobs,
        Arr.flatMap((job) => job.asks),
      );
      const kept = yield* readSaved(scope.cwd, asks);
      const saved = savedOnes(kept);
      const [resting, open] = restingOnes(missingJobs(jobs, saved));
      const settled = {
        ...saved,
        ...resting,
        ...(yield* askWorker(scope, progress, open)),
      };
      return pipe(
        jobs,
        Arr.map((job) => settledAsks(job, settled)),
      );
    }),
    finish: Effect.suspend(() => restAfter(scope.linted, MutableRef.get(progress).settledJobs)),
  };
};
