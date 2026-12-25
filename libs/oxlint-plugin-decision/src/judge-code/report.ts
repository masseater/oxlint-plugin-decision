import type { Context, Location } from "@oxlint/plugins";
import { Array as Arr, Option, Record as Rec, pipe, Function as Fn } from "effect";

import { OUT_OF_BUDGET, failsInCi, warnOnce } from "#/decision/index.ts";
import type { Match, ResolvedOptions } from "#/decision/index.ts";
import type { Asking } from "#/settle-asks/index.ts";

import { explainerFor } from "./explain.ts";
import type { Explainer } from "./explain.ts";
import { judgeMatches } from "./judge-matches.ts";
import type { Judged, ModelPass, Violation } from "./judge-matches.ts";
import { placesOf } from "./locate.ts";
import type { Place, Places } from "./locate.ts";
import { countUnjudged } from "./unjudged.ts";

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

const isViolation = (judged: Judged): judged is Violation => judged.outcome.kind === "violated";

const reportViolation = (run: FileRun, { match, outcome }: Violation, loc: Location): void => {
  const { rule } = match;
  run.contextOf(match).report({
    loc,
    messageId: "yes",
    data: {
      id: rule.id,
      model: outcome.served,
      score: outcome.yes.toFixed(DECIMALS),
      cutoff: rule.cutoff.toFixed(DECIMALS),
      question: rule.message ?? rule.question,
    },
  });
};

const failureOf = (
  { match, outcome }: Judged,
  { failure }: Pick<Place, "failure">,
): Option.Option<Failure> => {
  if (outcome.kind === "unanswered") {
    return Option.some({ messageId: "unanswered", match, reason: outcome.reason });
  }
  return failure.pipe(Option.map((reason) => ({ messageId: "unlocated", match, reason })));
};

/** @hime5 oxlint-plugin-decision.report.reporting */
interface Reporting {
  readonly run: FileRun;
  readonly places: Places;
  readonly explain: Explainer;
}

const reportJudged =
  ({ run, places, explain }: Reporting) =>
  (judged: Judged): Option.Option<Failure> => {
    const place = Option.getOrElse(Option.fromUndefinedOr(places.get(judged)), (): Place => ({
      loc: judged.match.loc,
      asked: [],
      failure: Option.none(),
    }));
    explain(judged, place);
    if (isViolation(judged)) {
      reportViolation(run, judged, place.loc);
    }
    return failureOf(judged, place);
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

const warnAbout = ({ filename }: FileRun, { messageId, reason }: Failure): void => {
  warnOnce(reason, `${reason} (${filename})`);
  if (messageId === "unanswered") {
    countUnjudged(reason, filename);
  }
};

const reportFailures = (run: FileRun, failures: readonly Failure[]): void => {
  const bySameReason = Arr.groupBy(failures, ({ messageId, reason }) => `${messageId} ${reason}`);
  for (const same of Rec.values(bySameReason)) {
    const first = Arr.headNonEmpty(same);
    if (failsInCi(run.options) && !OUT_OF_BUDGET.test(first.reason)) {
      failInCi(run, first, same);
    } else {
      warnAbout(run, first);
    }
  }
};

export const reportModels: {
  (passes: readonly ModelPass[]): (run: FileRun) => void;
  (run: FileRun, passes: readonly ModelPass[]): void;
} = Fn.dual(DATA_FIRST_ARITY, (run: FileRun, passes: readonly ModelPass[]): void => {
  const started = performance.now();
  const judged = judgeMatches(run.asking, passes);
  const places = placesOf(run.asking, pipe(judged, Arr.filter(isViolation)));
  const explain = explainerFor({
    setting: run.options.explain,
    cwd: run.asking.cwd,
    filename: run.filename,
    durationMs: Math.round(performance.now() - started),
  });
  const failures = pipe(judged, Arr.map(reportJudged({ run, places, explain })), Arr.getSomes);
  reportFailures(run, failures);
});
