import type { Context, Location } from "@oxlint/plugins";
import { Array as Arr, Effect, Record as Rec, String as Str } from "effect";

import { isOutOfBudget, isTooLong, noAnswerReason } from "#/ask/index.ts";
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
  readonly file: string;
  readonly policy: AskingPolicy;
}

/** @hime5 oxlint-plugin-decision.failures.texts */
const TEXTS = {
  unanswered: {
    passes: "the decision model did not answer about some code, so it passes",
    fails: "the decision model did not answer about some code, so the run fails",
  },
  unlocated: {
    passes:
      "the decision model did not answer where a violation is, so it is reported where the code starts",
    fails: "the decision model did not answer where a violation is, so the run fails",
  },
} as const satisfies Readonly<Record<Failure["kind"], object>>;

/** @hime5 oxlint-plugin-decision.failures.request-id */
const REQUEST_ID = /[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/giu;

const withoutRequestIds = Str.replaceAll(REQUEST_ID, "");

/** @hime5 oxlint-plugin-decision.failures.warning */
interface Warning {
  readonly kind: Failure["kind"];
  readonly outcome: "fails" | "passes";
  readonly reason: string;
  readonly file: string;
}

const warnAbout = ({ kind, outcome, reason, file }: Warning): Effect.Effect<void> => {
  const text = TEXTS[kind][outcome];
  return warnOnce(`${text} ${withoutRequestIds(reason)}`, `${text}: ${reason} (first in ${file})`);
};

const failRun = Effect.fn(function* failRun(failed: Omit<Warning, "outcome">) {
  yield* warnAbout({ ...failed, outcome: "fails" });
  yield* Effect.sync(() => {
    globalThis.process.exitCode = 1;
  });
});

/** @hime5 oxlint-plugin-decision.failures.unanswered-report */
interface UnansweredReport {
  readonly file: string;
  readonly reporter: Context;
  readonly loc: Location;
  readonly reason: string;
  readonly questions: string;
}

export const failForUnanswered = Effect.fn(function* failForUnanswered({
  file,
  reporter,
  loc,
  reason,
  questions,
}: UnansweredReport) {
  reporter.report({ loc, messageId: "unanswered", data: { reason, questions } });
  yield* failRun({ kind: "unanswered", reason, file });
});

export const reasonOf = ({ model, noAnswer }: Pick<Failure, "model" | "noAnswer">): string =>
  `${model.id}: ${noAnswerReason(noAnswer)}`;

const failInCi = Effect.fn(function* failInCi(
  file: string,
  failure: Failure,
  same: readonly Failure[],
) {
  const { kind, match } = failure;
  const { reporter, loc, rule } = match;
  const reason = reasonOf(failure);
  if (kind === "unanswered") {
    yield* failForUnanswered({ file, reporter, loc, reason, questions: String(same.length) });
  } else {
    reporter.report({ loc, messageId: "unlocated", data: { id: rule.id, reason } });
    yield* failRun({ kind, reason, file });
  }
});

const mayFailTheRun = ({ noAnswer }: Failure): boolean =>
  !isOutOfBudget(noAnswer) && !isTooLong(noAnswer);

const kindOfFailure = (failure: Failure): string =>
  `${failure.kind} ${withoutRequestIds(reasonOf(failure))}`;

export const reportFailures = (
  { file, policy }: FailureScope,
  failures: readonly Failure[],
): Effect.Effect<void> =>
  Effect.forEach(
    Rec.values(Arr.groupBy(failures, kindOfFailure)),
    (same) => {
      const first = Arr.headNonEmpty(same);
      if (policy === CI_BEHAVIOR.fail && mayFailTheRun(first)) {
        return failInCi(file, first, same);
      }
      return warnAbout({ kind: first.kind, outcome: "passes", reason: reasonOf(first), file });
    },
    { concurrency: 1, discard: true },
  );
