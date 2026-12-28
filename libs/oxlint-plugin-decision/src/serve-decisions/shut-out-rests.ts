import { Option } from "effect";
import type { Effect } from "effect";

import type { sendRequest } from "#/providers/index.ts";

type SendFailure = Effect.Error<ReturnType<typeof sendRequest>>;

/** @hime5 oxlint-plugin-decision.shut-out-rests.longest-rest-ms */
const LONGEST_REST_MS = 60_000;

/** @hime5 oxlint-plugin-decision.shut-out-rests.rest */
interface Rest {
  readonly until: number;
  readonly cause: SendFailure["cause"];
}

/** @hime5 oxlint-plugin-decision.shut-out-rests.shut-out-rests */
interface ShutOutRests {
  readonly at: (endpoint: string, now: number) => Option.Option<SendFailure["cause"]>;
  readonly add: (endpoint: string, now: number, failure: SendFailure) => void;
}

export const makeShutOutRests = (): ShutOutRests => {
  const rests = new Map<string, Rest>();
  return {
    at: (endpoint, now): Option.Option<SendFailure["cause"]> =>
      Option.fromUndefinedOr(rests.get(endpoint)).pipe(
        Option.filter(({ until }) => now < until),
        Option.map(({ cause }) => cause),
      ),
    add: (endpoint, now, { cause, retryAfterMs }): void => {
      const wanted = Option.getOrElse(retryAfterMs, () => LONGEST_REST_MS);
      rests.set(endpoint, { until: now + Math.min(wanted, LONGEST_REST_MS), cause });
    },
  };
};
