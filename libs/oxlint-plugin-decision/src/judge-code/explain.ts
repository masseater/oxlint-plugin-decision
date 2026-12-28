import { relativeTo } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Console,
  Effect,
  Function as Fn,
  Number as Num,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import { noAnswerReason, probabilitiesOf, questionAt, questionIdAt } from "#/ask/index.ts";

import { envOf, isOffWord } from "./environment.ts";
import { PRINTED } from "./explain-text.ts";
import type { Explanation } from "./explain-text.ts";
import type { Judged, SettledAsk } from "./judge-matches.ts";
import type { Place } from "./locate.ts";
import type { ResolvedOptions } from "./match.ts";

type ExplainSetting = ResolvedOptions["explain"];

/** @hime5 oxlint-plugin-decision.explain.print */
type Print = (explanation: Explanation) => string;

type AskedMatch = Explanation["about"];

/** @hime5 oxlint-plugin-decision.explain.env-var */
const EXPLAIN_ENV = "OXLINT_DECISION_EXPLAIN";

/** @hime5 oxlint-plugin-decision.explain.state-head-chars */
const STATE_HEAD_CHARS = 60;

/** @hime5 oxlint-plugin-decision.explain.explain-run */
interface ExplainRun {
  readonly setting: ExplainSetting;
  readonly cwd: string;
  readonly filename: string;
  readonly durationMs: number;
}

/** @hime5 oxlint-plugin-decision.explain.explainer */
type Explainer = (judged: Judged, place: Place) => void;

const fromSetting = (setting: ExplainSetting): Option.Option<Print> => {
  if (Predicate.isString(setting)) {
    return Option.some(PRINTED[setting]);
  }
  return Option.liftPredicate(PRINTED.text, () => setting);
};

const fromEnv = (value: string): Option.Option<Print> => {
  if (isOffWord(value)) {
    return Option.none();
  }
  return Option.orElseSome(
    Rec.get<string, Print>(PRINTED, Str.toLowerCase(value)),
    () => PRINTED.text,
  );
};

const printFor = (setting: ExplainSetting): Option.Option<Print> =>
  Option.match(envOf(EXPLAIN_ENV), { onNone: () => fromSetting(setting), onSome: fromEnv });

const probabilitiesIn = ({ settled }: SettledAsk): Readonly<Record<string, number>> => {
  if (settled.kind === "answered") {
    return probabilitiesOf(settled.answer);
  }
  return {};
};

const explained =
  (index: number) =>
  (asked: SettledAsk): AskedMatch["questions"][number] => {
    const { ask } = asked;
    const snippet = `s${String(index)}`;
    const { instructions } = questionAt(ask, { snippet, context: `c${String(index)}` });
    return {
      id: questionIdAt(ask, snippet),
      question: instructions,
      probabilities: probabilitiesIn(asked),
    };
  };

const summaryOf = (text: string): AskedMatch["state"] => ({
  chars: text.length,
  head: pipe(text, Str.replaceAll(/\s+/gu, " "), Str.trim, Str.takeLeft(STATE_HEAD_CHARS)),
});

const isCached = ({ settled }: SettledAsk): boolean =>
  settled.kind === "answered" && settled.cached;

const explainedOutcomeOf = (
  { outcome }: Judged,
  asked: readonly SettledAsk[],
): Explanation["outcome"] => {
  if (outcome.kind === "unanswered") {
    return { kind: "unanswered", error: noAnswerReason(outcome.noAnswer) };
  }
  return {
    kind: "answered",
    served: outcome.served,
    cached: pipe(asked, Arr.every(isCached)),
    yes: outcome.yes,
    reported: outcome.kind === "violated",
  };
};

const fileIn = (cwd: string, filename: string): string =>
  Option.match(relativeTo(cwd)(filename), {
    onNone: () => filename,
    onSome: ({ length }) => Str.takeRight(filename, length),
  });

const explanationOf = (
  { cwd, filename, durationMs }: ExplainRun,
  judged: Judged,
  place: Place,
): Explanation => {
  const { match, model, index, verdictAsk } = judged;
  const { start } = place.loc;
  const asked = Arr.prepend(place.asked, verdictAsk);
  return {
    about: {
      file: fileIn(cwd, filename),
      line: start.line,
      column: Num.increment(start.column),
      rule: match.rule.id,
      model: model.id,
      cutoff: match.rule.cutoff,
      durationMs,
      state: summaryOf(match.snippet),
      questions: pipe(asked, Arr.map(explained(index))),
    },
    outcome: explainedOutcomeOf(judged, asked),
  };
};

export const explainerFor = (run: ExplainRun): Explainer =>
  Option.match(printFor(run.setting), {
    onNone: (): Explainer => Fn.constVoid,
    onSome:
      (print): Explainer =>
      (judged, place) => {
        const line = print(explanationOf(run, judged, place));
        Effect.runFork(Console.error(line));
      },
  });
