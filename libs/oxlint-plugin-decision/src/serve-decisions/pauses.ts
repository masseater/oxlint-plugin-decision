import { Option } from "effect";

import type { SendFailure } from "./send-failure.ts";

/** @hime5 oxlint-plugin-decision.pauses.longest-pause-ms */
const LONGEST_PAUSE_MS = 60_000;

/** @hime5 oxlint-plugin-decision.pauses.pause */
interface Pause {
  readonly until: number;
  readonly failure: SendFailure;
}

/**
 * @hime5 oxlint-plugin-decision.pauses.pauses
 * @internal
 */
export interface Pauses {
  readonly at: (endpoint: string, now: number) => Option.Option<SendFailure>;
  readonly add: (endpoint: string, now: number, failure: SendFailure) => void;
}

/** @internal */
export const makePauses = (): Pauses => {
  const pauses = new Map<string, Pause>();
  return {
    at: (endpoint, now): Option.Option<SendFailure> =>
      Option.fromUndefinedOr(pauses.get(endpoint)).pipe(
        Option.filter(({ until }) => now < until),
        Option.map(({ failure }) => failure),
      ),
    add: (endpoint, now, failure): void => {
      const wanted = Option.getOrElse(failure.retryAfterMs, () => LONGEST_PAUSE_MS);
      pauses.set(endpoint, { until: now + Math.min(wanted, LONGEST_PAUSE_MS), failure });
    },
  };
};
