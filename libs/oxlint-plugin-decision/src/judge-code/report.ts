import type { Context, Location } from "@oxlint/plugins";
import { relativeTo } from "@r_masseater/quinvaro";
import { Array as Arr, Clock, Effect, Option, String as Str, pipe } from "effect";

import type { AskingPolicy } from "./environment.ts";
import { explainerFor } from "./explain.ts";
import { reasonOf, reportFailures } from "./failures.ts";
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
  readonly file: string;
  readonly explain: ResolvedOptions["explain"];
  readonly policy: AskingPolicy;
  readonly asking: Asking;
}

const isViolation = (judged: Judged): judged is Violation => judged.outcome.kind === "violated";

const reportViolation = ({ match, outcome }: Violation, loc: Location): Effect.Effect<void> =>
  Effect.sync(() => {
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
  });

const reportTooLong = (
  { match, model }: Judged,
  noAnswer: Failure["noAnswer"],
): Effect.Effect<void> =>
  Effect.sync(() => {
    const { reporter, loc, rule } = match;
    const data = { id: rule.id, reason: reasonOf({ model, noAnswer }) };
    reporter.report({ loc, messageId: "tooLong", data });
  });

const failureOf = (
  { model, match, outcome }: Judged,
  { noAnswer: unlocated }: Place,
): Option.Option<Failure> => {
  if (outcome.kind === "unanswered") {
    return Option.some({ kind: "unanswered", model, match, noAnswer: outcome.noAnswer });
  }
  return unlocated.pipe(
    Option.map((noAnswer): Failure => ({ kind: "unlocated", model, match, noAnswer })),
  );
};

export const fileIn = ({ cwd, filename }: Context): string =>
  Option.match(relativeTo(cwd)(filename), {
    onNone: () => filename,
    onSome: ({ length }) => Str.takeRight(filename, length),
  });

export const reportModels = Effect.fn(function* reportModels(
  run: FileRun,
  models: readonly ModelMatches[],
) {
  const { file } = run;
  const started = yield* Clock.currentTimeMillis;
  const judged = yield* judgeMatches(run.asking, models);
  const places = yield* placesOf(run.asking, pipe(judged, Arr.filter(isViolation)));
  const explain = yield* explainerFor({
    setting: run.explain,
    file,
    durationMs: (yield* Clock.currentTimeMillis) - started,
  });
  const failures = yield* Effect.forEach(
    judged,
    Effect.fnUntraced(function* reportJudged(one) {
      const place = Option.getOrElse(Option.fromUndefinedOr(places.get(one)), (): Place => ({
        loc: one.match.loc,
        asked: [],
        noAnswer: Option.none(),
      }));
      yield* explain(one, place);
      if (isViolation(one)) {
        yield* reportViolation(one, place.loc);
      } else if (one.outcome.kind === "unreadable") {
        yield* reportTooLong(one, one.outcome.noAnswer);
      }
      return failureOf(one, place);
    }),
    { concurrency: 1 },
  );
  yield* reportFailures({ file, policy: run.policy }, Arr.getSomes(failures));
});
