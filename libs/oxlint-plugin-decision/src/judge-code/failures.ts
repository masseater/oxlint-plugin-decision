import type { Context, Location } from "@oxlint/plugins";
import { Array as Arr, Record as Rec } from "effect";

import { isOutOfBudget, noAnswerReason } from "#/ask/index.ts";
import { warnOnce } from "#/notices.ts";

import type { NoAnswer } from "./judge-matches.ts";
import type { Match } from "./match.ts";
import type { MESSAGES } from "./messages.ts";
import { countUnjudged } from "./unjudged.ts";

/** @hime5 oxlint-plugin-decision.failures.failed */
const FAILED = 1;

/** @hime5 oxlint-plugin-decision.failures.failure */
export interface Failure {
  readonly messageId: Exclude<keyof typeof MESSAGES, "yes">;
  readonly match: Match;
  readonly noAnswer: NoAnswer;
}

/** @hime5 oxlint-plugin-decision.failures.judged-file */
interface JudgedFile {
  readonly filename: string;
  readonly fails: boolean;
}

/** @hime5 oxlint-plugin-decision.failures.unanswered */
interface Unanswered {
  readonly reporter: Context;
  readonly loc: Location;
  readonly reason: string;
  readonly questions: string;
}

export const failForUnanswered = ({ reporter, loc, reason, questions }: Unanswered): void => {
  reporter.report({ loc, messageId: "unanswered", data: { reason, questions } });
  globalThis.process.exitCode = FAILED;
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

const warnAbout = (filename: string, { messageId, noAnswer }: Failure): void => {
  const reason = noAnswerReason(noAnswer);
  warnOnce(reason, `${reason} (${filename})`);
  if (messageId === "unanswered") {
    countUnjudged(reason, filename);
  }
};

export const reportFailures = (
  { fails, filename }: JudgedFile,
  failures: readonly Failure[],
): void => {
  const bySameReason = Arr.groupBy(
    failures,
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
