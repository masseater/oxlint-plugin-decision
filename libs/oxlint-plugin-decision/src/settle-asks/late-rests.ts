import { Option } from "effect";

import type { NoAnswerCause } from "#/ask/index.ts";

/** @hime5 oxlint-plugin-decision.late-rests.rest-ms */
const REST_MS = 600_000;

/** @hime5 oxlint-plugin-decision.late-rests.late-streak */
type LateStreak =
  | { readonly kind: "late-once" }
  | { readonly kind: "resting"; readonly cause: NoAnswerCause; readonly until: number };

/** @hime5 oxlint-plugin-decision.late-rests.timeliness */
export type Timeliness =
  | { readonly kind: "in-time" }
  | { readonly kind: "late"; readonly cause: NoAnswerCause };

/** @hime5 oxlint-plugin-decision.late-rests.endpoint-timeliness */
interface EndpointTimeliness {
  readonly endpoint: string;
  readonly now: number;
  readonly timeliness: Timeliness;
}

/** @hime5 oxlint-plugin-decision.late-rests.late-rests */
interface LateRests {
  readonly at: (endpoint: string, now: number) => Option.Option<NoAnswerCause>;
  readonly finish: (ended: EndpointTimeliness) => void;
}

export const makeLateRests = (): LateRests => {
  const streaks = new Map<string, LateStreak>();
  return {
    at: (endpoint, now): Option.Option<NoAnswerCause> =>
      Option.fromUndefinedOr(streaks.get(endpoint)).pipe(
        Option.filter((streak) => streak.kind === "resting"),
        Option.filter(({ until }) => now < until),
        Option.map(({ cause }) => cause),
      ),
    finish: ({ endpoint, now, timeliness }): void => {
      if (timeliness.kind === "in-time") {
        streaks.delete(endpoint);
      } else if (streaks.has(endpoint)) {
        streaks.set(endpoint, { kind: "resting", cause: timeliness.cause, until: now + REST_MS });
      } else {
        streaks.set(endpoint, { kind: "late-once" });
      }
    },
  };
};
