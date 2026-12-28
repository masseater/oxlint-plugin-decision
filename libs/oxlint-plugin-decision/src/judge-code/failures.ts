import type { Context, Location } from "@oxlint/plugins";
import { Array as Arr, Record as Rec, String as Str, pipe } from "effect";

import { isOutOfBudget, isTooLong, noAnswerReason } from "#/ask/index.ts";
import type { NoAnswer } from "#/ask/index.ts";
import { warnOnce } from "#/notices.ts";
import { CI_BEHAVIOR } from "#/options/index.ts";

import type { AskingPolicy } from "./environment.ts";
import type { Match } from "./match.ts";

/** @hime5 oxlint-plugin-decision.failures.failure */
export interface Failure {
  readonly kind: "unanswered" | "unlocated";
  readonly match: Match;
  readonly noAnswer: NoAnswer;
}

/** @hime5 oxlint-plugin-decision.failures.failure-scope */
interface FailureScope {
  readonly filename: string;
  readonly policy: AskingPolicy;
}

/** @hime5 oxlint-plugin-decision.failures.unanswered-report */
interface UnansweredReport {
  readonly reporter: Context;
  readonly loc: Location;
  readonly reason: string;
  readonly questions: string;
}

export const failForUnanswered = ({ reporter, loc, reason, questions }: UnansweredReport): void => {
  reporter.report({ loc, messageId: "unanswered", data: { reason, questions } });
  globalThis.process.exitCode = 1;
};

const failInCi = ({ kind, match, noAnswer }: Failure, same: readonly Failure[]): void => {
  const { reporter, loc, rule } = match;
  const reason = noAnswerReason(noAnswer);
  if (kind === "unanswered") {
    failForUnanswered({ reporter, loc, reason, questions: String(same.length) });
  } else {
    reporter.report({ loc, messageId: "unlocated", data: { id: rule.id, reason } });
    globalThis.process.exitCode = 1;
  }
};

/** @hime5 oxlint-plugin-decision.failures.warnings */
const WARNINGS = {
  unanswered: "the decision model did not answer about some code, so it passes",
  unlocated:
    "the decision model did not answer where a violation is, so it is reported where the code starts",
} as const satisfies Readonly<Record<Failure["kind"], string>>;

/** @hime5 oxlint-plugin-decision.failures.request-id */
const REQUEST_ID = /[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/giu;

const kindOfFailure = ({ kind, noAnswer }: Failure): string =>
  `${kind} ${Str.replaceAll(REQUEST_ID, "")(noAnswerReason(noAnswer))}`;

const warnAbout = (filename: string, failure: Failure): void => {
  const { kind, noAnswer } = failure;
  warnOnce(
    kindOfFailure(failure),
    `${WARNINGS[kind]}: ${noAnswerReason(noAnswer)} (first in ${filename})`,
  );
};

const isUnread = ({ kind, noAnswer }: Failure): boolean =>
  kind === "unanswered" && isTooLong(noAnswer);

const reportTooLong = ({ match, noAnswer }: Failure): void => {
  const { reporter, loc, rule } = match;
  const data = { id: rule.id, reason: noAnswerReason(noAnswer) };
  reporter.report({ loc, messageId: "tooLong", data });
};

export const reportFailures = (
  { filename, policy }: FailureScope,
  failures: readonly Failure[],
): void => {
  for (const failure of pipe(failures, Arr.filter(isUnread))) {
    reportTooLong(failure);
  }
  const bySameReason = Arr.groupBy(
    pipe(
      failures,
      Arr.filter((failure) => !isUnread(failure)),
    ),
    kindOfFailure,
  );
  for (const same of Rec.values(bySameReason)) {
    const first = Arr.headNonEmpty(same);
    if (policy === CI_BEHAVIOR.fail && !isOutOfBudget(first.noAnswer)) {
      failInCi(first, same);
    } else {
      warnAbout(filename, first);
    }
  }
};
