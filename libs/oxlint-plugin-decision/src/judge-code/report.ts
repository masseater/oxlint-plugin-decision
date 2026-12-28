import type { Location } from "@oxlint/plugins";
import { Array as Arr, Option, pipe } from "effect";

import type { AskingPolicy } from "./environment.ts";
import { explainerFor } from "./explain.ts";
import { reportFailures } from "./failures.ts";
import type { Failure } from "./failures.ts";
import { judgeMatches } from "./judge-matches.ts";
import type { Asking, Judged, ModelMatches, Violation } from "./judge-matches.ts";
import { placesOf } from "./locate.ts";
import type { Place } from "./locate.ts";
import type { ResolvedOptions } from "./match.ts";

/** @hime5 oxlint-plugin-decision.report.decimals */
const DECIMALS = 2;

/** @hime5 oxlint-plugin-decision.report.file-run */
interface FileRun {
  readonly cwd: string;
  readonly filename: string;
  readonly explain: ResolvedOptions["explain"];
  readonly policy: AskingPolicy;
  readonly asking: Asking;
}

const isViolation = (judged: Judged): judged is Violation => judged.outcome.kind === "violated";

const reportViolation = ({ match, outcome }: Violation, loc: Location): void => {
  const { rule, reporter } = match;
  reporter.report({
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
  { noAnswer: unlocated }: Place,
): Option.Option<Failure> => {
  if (outcome.kind === "unanswered") {
    return Option.some({ kind: "unanswered", match, noAnswer: outcome.noAnswer });
  }
  return unlocated.pipe(
    Option.map((noAnswer): Failure => ({ kind: "unlocated", match, noAnswer })),
  );
};

export const reportModels = (run: FileRun, models: readonly ModelMatches[]): void => {
  const started = performance.now();
  const judged = judgeMatches(run.asking, models);
  const places = placesOf(run.asking, pipe(judged, Arr.filter(isViolation)));
  const explain = explainerFor({
    setting: run.explain,
    cwd: run.cwd,
    filename: run.filename,
    durationMs: Math.round(performance.now() - started),
  });
  const failures = pipe(
    judged,
    Arr.map((one) => {
      const place = Option.getOrElse(Option.fromUndefinedOr(places.get(one)), (): Place => ({
        loc: one.match.loc,
        asked: [],
        noAnswer: Option.none(),
      }));
      explain(one, place);
      if (isViolation(one)) {
        reportViolation(one, place.loc);
      }
      return failureOf(one, place);
    }),
    Arr.getSomes,
  );
  reportFailures(run, failures);
};
