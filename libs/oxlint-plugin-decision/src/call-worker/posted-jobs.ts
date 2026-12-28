import { Array as Arr, Option, Struct, pipe } from "effect";

import type { KeyedAsk } from "#/ask/index.ts";
import type { ProviderName } from "#/providers/index.ts";

interface Job<Asked> {
  readonly provider: ProviderName;
  readonly endpoint: string;
  readonly model: string;
  readonly asks: readonly Asked[];
}

export interface JobsCall<Asked = KeyedAsk> {
  readonly cwd: string;
  readonly leftMs: number;
  readonly timeoutMs: number;
  readonly jobs: readonly Job<Asked>[];
}

/** @hime5 oxlint-plugin-decision.posted-jobs.posted-ask */
interface PostedAsk extends Omit<KeyedAsk, "context"> {
  readonly contextAt?: number;
}

/** @hime5 oxlint-plugin-decision.posted-jobs.posted-jobs */
export interface PostedJobs extends JobsCall<PostedAsk> {
  readonly kind: "jobs";
  readonly contexts: readonly string[];
}

const withAsks = <From, To>(
  call: JobsCall<From>,
  change: (ask: From) => To,
): JobsCall<To>["jobs"] =>
  pipe(
    call.jobs,
    Arr.map((job) => ({ ...job, asks: pipe(job.asks, Arr.map(change)) })),
  );

export const posted = (call: JobsCall): PostedJobs => {
  const places = new Map<string, number>();
  const jobs = withAsks(call, (ask): PostedAsk => {
    const rest = Struct.omit(ask, ["context"]);
    return Option.match(Option.fromUndefinedOr(ask.context), {
      onNone: () => rest,
      onSome: (text) => ({
        ...rest,
        contextAt: places.getOrInsertComputed(text, () => places.size),
      }),
    });
  });
  return { ...call, kind: "jobs", jobs, contexts: [...places.keys()] };
};

export const received = ({ kind: _kind, contexts, ...call }: PostedJobs): JobsCall => ({
  ...call,
  jobs: withAsks(call, ({ contextAt, ...ask }): KeyedAsk =>
    Option.fromUndefinedOr(contextAt).pipe(
      Option.flatMap((at) => Arr.get(contexts, at)),
      Option.match({ onNone: () => ask, onSome: (context) => ({ ...ask, context }) }),
    ),
  ),
});
