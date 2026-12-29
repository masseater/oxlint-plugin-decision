import { Option } from "effect";
import type { Effect } from "effect";

import type { sendRequest } from "#/providers/index.ts";

type SendFailure = Effect.Error<ReturnType<typeof sendRequest>>;

/** @hime5 oxlint-plugin-decision.shut-out-rests.longest-rest-ms */
const LONGEST_REST_MS = 60_000;

/** @hime5 oxlint-plugin-decision.shut-out-rests.rest */
export interface Rest {
  readonly until: number;
  readonly askedAgainAt: number;
  readonly cause: SendFailure["cause"];
}

/** @hime5 oxlint-plugin-decision.shut-out-rests.shut-out-rests */
interface ShutOutRests {
  readonly at: (source: string, now: number) => Option.Option<Rest>;
  readonly add: (source: string, now: number, failure: SendFailure) => void;
}

export const makeShutOutRests = (): ShutOutRests => {
  const rests = new Map<string, Rest>();
  return {
    at: (source, now): Option.Option<Rest> =>
      Option.fromUndefinedOr(rests.get(source)).pipe(
        Option.filter(({ askedAgainAt }) => now < askedAgainAt),
      ),
    add: (source, now, { cause, retryAfterMs }): void => {
      const wanted = Option.getOrElse(retryAfterMs, () => LONGEST_REST_MS);
      rests.set(source, {
        until: now + wanted,
        askedAgainAt: now + Math.min(wanted, LONGEST_REST_MS),
        cause,
      });
    },
  };
};
