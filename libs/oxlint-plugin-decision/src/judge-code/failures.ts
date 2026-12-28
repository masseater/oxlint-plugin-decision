import type { Context, Location } from "@oxlint/plugins";
import { Array as Arr, Record as Rec, String as Str } from "effect";

import { isOutOfBudget, noAnswerReason } from "#/ask/index.ts";
import type { NoAnswer } from "#/ask/index.ts";
import { warnOnce } from "#/notices.ts";
import { CI_BEHAVIOR } from "#/options/index.ts";

import type { AskingPolicy } from "./environment.ts";
import type { Match, ModelRef } from "./match.ts";

/** @hime5 oxlint-plugin-decision.failures.failure */
export interface Failure {
  readonly kind: "unanswered" | "unlocated";
  readonly model: ModelRef;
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

export const reasonOf = ({ model, noAnswer }: Pick<Failure, "model" | "noAnswer">): string =>
  `${model.id}: ${noAnswerReason(noAnswer)}`;

const failInCi = (failure: Failure, same: readonly Failure[]): void => {
  const { kind, match } = failure;
  const { reporter, loc, rule } = match;
  const reason = reasonOf(failure);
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

const kindOfFailure = (failure: Failure): string =>
  `${failure.kind} ${Str.replaceAll(REQUEST_ID, "")(reasonOf(failure))}`;

const warnAbout = (filename: string, failure: Failure): void => {
  warnOnce(
    kindOfFailure(failure),
    `${WARNINGS[failure.kind]}: ${reasonOf(failure)} (first in ${filename})`,
  );
};

export const reportFailures = (
  { filename, policy }: FailureScope,
  failures: readonly Failure[],
): void => {
  for (const same of Rec.values(Arr.groupBy(failures, kindOfFailure))) {
    const first = Arr.headNonEmpty(same);
    if (policy === CI_BEHAVIOR.fail && !isOutOfBudget(first.noAnswer)) {
      failInCi(first, same);
    } else {
      warnAbout(filename, first);
    }
  }
};
