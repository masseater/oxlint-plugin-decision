import type { Context, Location } from "@oxlint/plugins";
import { Array as Arr, Record as Rec, pipe } from "effect";

import { isOutOfBudget, isTooLong, noAnswerReason } from "#/ask/index.ts";
import type { NoAnswer } from "#/ask/index.ts";
import { warnOnce } from "#/notices.ts";

import type { Match } from "./match.ts";
import type { MESSAGES } from "./messages.ts";

/** @hime5 oxlint-plugin-decision.failures.failure */
export interface Failure {
  readonly messageId: Exclude<keyof typeof MESSAGES, "tooLong" | "yes">;
  readonly match: Match;
  readonly noAnswer: NoAnswer;
}

/** @hime5 oxlint-plugin-decision.failures.judged-file */
interface JudgedFile {
  readonly filename: string;
  readonly fails: boolean;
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

const failInCi = ({ messageId, match, noAnswer }: Failure, same: readonly Failure[]): void => {
  const { reporter, loc, rule } = match;
  const reason = noAnswerReason(noAnswer);
  if (messageId === "unanswered") {
    failForUnanswered({ reporter, loc, reason, questions: String(same.length) });
  } else {
    reporter.report({ loc, messageId, data: { id: rule.id, reason } });
  }
};

/** @hime5 oxlint-plugin-decision.failures.warnings */
const WARNINGS = {
  unanswered: "the decision model did not answer about some code, so it passes",
  unlocated:
    "the decision model did not answer where a violation is, so it is reported where the code starts",
} as const satisfies Readonly<Record<Failure["messageId"], string>>;

const warnAbout = (filename: string, { messageId, noAnswer }: Failure): void => {
  const warning = `${WARNINGS[messageId]}: ${noAnswerReason(noAnswer)}`;
  warnOnce(warning, `${warning} (first in ${filename})`);
};

const isUnread = ({ messageId, noAnswer }: Failure): boolean =>
  messageId === "unanswered" && isTooLong(noAnswer);

const reportTooLong = ({ match, noAnswer }: Failure): void => {
  const { reporter, loc, rule } = match;
  const data = { id: rule.id, reason: noAnswerReason(noAnswer) };
  reporter.report({ loc, messageId: "tooLong", data });
};

export const reportFailures = (
  { fails, filename }: JudgedFile,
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
    ({ messageId, noAnswer }) => `${messageId} ${noAnswerReason(noAnswer)}`,
  );
  for (const same of Rec.values(bySameReason)) {
    const first = Arr.headNonEmpty(same);
    if (fails && !isOutOfBudget(first.noAnswer)) {
      failInCi(first, same);
    } else {
      warnAbout(filename, first);
    }
  }
};
