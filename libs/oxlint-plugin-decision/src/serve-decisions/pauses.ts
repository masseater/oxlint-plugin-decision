import { Option } from "effect";
import type { Effect } from "effect";

import type { sendRequest } from "#/providers/index.ts";

type SendFailure = Effect.Error<ReturnType<typeof sendRequest>>;

/** @hime5 oxlint-plugin-decision.pauses.longest-pause-ms */
const LONGEST_PAUSE_MS = 60_000;

/** @hime5 oxlint-plugin-decision.pauses.pause */
interface Pause {
  readonly until: number;
  readonly cause: SendFailure["cause"];
}

/** @hime5 oxlint-plugin-decision.pauses.pauses */
interface Pauses {
  readonly at: (endpoint: string, now: number) => Option.Option<SendFailure["cause"]>;
  readonly add: (endpoint: string, now: number, failure: SendFailure) => void;
}

export const makePauses = (): Pauses => {
  const pauses = new Map<string, Pause>();
  return {
    at: (endpoint, now): Option.Option<SendFailure["cause"]> =>
      Option.fromUndefinedOr(pauses.get(endpoint)).pipe(
        Option.filter(({ until }) => now < until),
        Option.map(({ cause }) => cause),
      ),
    add: (endpoint, now, { cause, retryAfterMs }): void => {
      const wanted = Option.getOrElse(retryAfterMs, () => LONGEST_PAUSE_MS);
      pauses.set(endpoint, { until: now + Math.min(wanted, LONGEST_PAUSE_MS), cause });
    },
  };
};
