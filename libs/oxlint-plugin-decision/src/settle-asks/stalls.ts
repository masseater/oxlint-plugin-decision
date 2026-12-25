import { Option } from "effect";

/** @hime5 oxlint-plugin-decision.stalls.files-in-a-row */
const FILES_IN_A_ROW = 2;

/** @hime5 oxlint-plugin-decision.stalls.one-more */
const ONE_MORE = 1;

/** @hime5 oxlint-plugin-decision.stalls.none-yet */
const NONE_YET = 0;

/** @hime5 oxlint-plugin-decision.stalls.rest-ms */
const REST_MS = 600_000;

/** @hime5 oxlint-plugin-decision.stalls.late-files */
interface LateFiles {
  readonly inARow: number;
  readonly reason: string;
  readonly until: number;
}

/** @hime5 oxlint-plugin-decision.stalls.finished-file */
export interface FinishedFile {
  readonly endpoint: string;
  readonly now: number;
  readonly late: Option.Option<string>;
}

/** @hime5 oxlint-plugin-decision.stalls.stalls */
export interface Stalls {
  readonly at: (endpoint: string, now: number) => Option.Option<string>;
  readonly finish: (file: FinishedFile) => void;
}

export const makeStalls = (): Stalls => {
  const byEndpoint = new Map<string, LateFiles>();
  const lateFilesAt = (endpoint: string): Option.Option<LateFiles> =>
    Option.fromUndefinedOr(byEndpoint.get(endpoint));
  return {
    at: (endpoint, now): Option.Option<string> =>
      lateFilesAt(endpoint).pipe(
        Option.filter(({ inARow, until }) => inARow >= FILES_IN_A_ROW && now < until),
        Option.map(({ reason }) => reason),
      ),
    finish: ({ endpoint, now, late }): void => {
      if (Option.isNone(late)) {
        byEndpoint.delete(endpoint);
        return;
      }
      const before = Option.match(lateFilesAt(endpoint), {
        onNone: () => NONE_YET,
        onSome: ({ inARow }) => inARow,
      });
      byEndpoint.set(endpoint, {
        inARow: before + ONE_MORE,
        reason: late.value,
        until: now + REST_MS,
      });
    },
  };
};
