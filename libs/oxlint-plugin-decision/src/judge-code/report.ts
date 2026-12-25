import type { Context, Location } from "@oxlint/plugins";
import { Array as Arr, Option, Record as Rec, pipe, Function as Fn } from "effect";

import { OUT_OF_BUDGET, failsInCi, isReported, warnOnce } from "#/decision/index.ts";
import type { Match, ResolvedOptions, Verdict } from "#/decision/index.ts";
import type { Asking } from "#/settle-asks/index.ts";

import { explainerFor } from "./explain.ts";
import type { Explainer } from "./explain.ts";
import { judgeMatches, verdictIn } from "./judge-matches.ts";
import type { Judged, ModelPass } from "./judge-matches.ts";
import { locateMatch } from "./locate.ts";

/** @hime5 oxlint-plugin-decision.report.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 oxlint-plugin-decision.report.decimals */
const DECIMALS = 2;

/** @hime5 oxlint-plugin-decision.report.failed */
const FAILED = 1;

/** @hime5 oxlint-plugin-decision.report.file-run */
export interface FileRun {
  readonly contextOf: (match: Match) => Context;
  readonly filename: string;
  readonly options: ResolvedOptions;
  readonly asking: Asking;
}

/** @hime5 oxlint-plugin-decision.report.failure */
interface Failure {
  readonly messageId: "unanswered" | "unlocated";
  readonly match: Match;
  readonly reason: string;
}

/** @hime5 oxlint-plugin-decision.report.unanswered */
export interface Unanswered {
  readonly context: Context;
  readonly loc: Location;
  readonly reason: string;
  readonly questions: string;
}

export const failForUnanswered = ({ context, loc, reason, questions }: Unanswered): void => {
  context.report({ loc, messageId: "unanswered", data: { reason, questions } });
  globalThis.process.exitCode = FAILED;
};

/** @hime5 oxlint-plugin-decision.report.finding */
interface Finding {
  readonly judged: Judged;
  readonly verdict: Verdict;
  readonly served: string;
  readonly loc: Location;
}

const reportFinding = (run: FileRun, { judged, verdict, served, loc }: Finding): void => {
  const { rule } = judged.match;
  run.contextOf(judged.match).report({
    loc,
    messageId: "yes",
    data: {
      id: rule.id,
      model: `${judged.model.provider.name}/${served}`,
      answer: verdict.answer,
      score: verdict.probability.toFixed(DECIMALS),
      cutoff: rule.cutoff.toFixed(DECIMALS),
      question: rule.message ?? rule.question,
    },
  });
};

const reportYes = (
  run: FileRun,
  explainer: Explainer,
  found: Omit<Finding, "loc">,
): readonly Failure[] => {
  const { judged } = found;
  const { loc, failure } = locateMatch(run.asking, judged);
  explainer.outcome(judged, { loc, reported: true });
  reportFinding(run, { ...found, loc });
  return pipe(
    Option.toArray(failure),
    Arr.map((reason): Failure => ({ messageId: "unlocated", match: judged.match, reason })),
  );
};

const reportJudged =
  (run: FileRun, explainer: Explainer) =>
  (judged: Judged): readonly Failure[] => {
    const { match, verdict } = judged;
    if (!verdict.settled.ok) {
      const { reason } = verdict.settled;
      explainer.failure(judged, reason);
      return [{ messageId: "unanswered", match, reason }];
    }
    const found = pipe(
      verdictIn(verdict),
      Option.filter((one) => isReported(match.rule, one)),
    );
    if (Option.isNone(found)) {
      explainer.outcome(judged, { loc: match.loc, reported: false });
      return [];
    }
    return reportYes(run, explainer, {
      judged,
      verdict: found.value,
      served: verdict.settled.model,
    });
  };

const failInCi = (
  run: FileRun,
  { messageId, match, reason }: Failure,
  same: readonly Failure[],
): void => {
  const context = run.contextOf(match);
  if (messageId === "unanswered") {
    const questions = String(same.length);
    failForUnanswered({ context, loc: match.loc, reason, questions });
    return;
  }
  context.report({ loc: match.loc, messageId, data: { id: match.rule.id, reason } });
};

const reportFailures = (run: FileRun, failures: readonly Failure[]): void => {
  const bySameReason = Arr.groupBy(failures, ({ messageId, reason }) => `${messageId} ${reason}`);
  for (const same of Rec.values(bySameReason)) {
    const first = Arr.headNonEmpty(same);
    if (failsInCi(run.options) && !OUT_OF_BUDGET.test(first.reason)) {
      failInCi(run, first, same);
    } else {
      warnOnce(first.reason, `${first.reason} (${run.filename})`);
    }
  }
};

export const reportModels: {
  (passes: readonly ModelPass[]): (run: FileRun) => void;
  (run: FileRun, passes: readonly ModelPass[]): void;
} = Fn.dual(DATA_FIRST_ARITY, (run: FileRun, passes: readonly ModelPass[]): void => {
  const started = performance.now();
  const judged = judgeMatches(run.asking, passes);
  const explainer = explainerFor({
    setting: run.options.explain,
    cwd: run.asking.cwd,
    filename: run.filename,
    durationMs: Math.round(performance.now() - started),
  });
  const failures = pipe(judged, Arr.flatMap(reportJudged(run, explainer)));
  reportFailures(run, failures);
});
