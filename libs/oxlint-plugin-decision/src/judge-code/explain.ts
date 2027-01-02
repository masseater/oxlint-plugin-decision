import type { Context, Location } from "@oxlint/plugins";
import {
  Array as Arr,
  Console,
  Effect,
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
  readonly file: string;
  readonly durationMs: number;
}

/** @hime5 oxlint-plugin-decision.explain.explainer */
type Explainer = (judged: Judged, place: Place) => Effect.Effect<void>;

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

const printFor = (setting: ExplainSetting): Effect.Effect<Option.Option<Print>> =>
  Effect.map(
    envOf(EXPLAIN_ENV),
    Option.match({ onNone: () => fromSetting(setting), onSome: fromEnv }),
  );

const probabilitiesIn = ({ settled }: SettledAsk): Readonly<Record<string, number>> => {
  if (settled.kind === "answered") {
    return probabilitiesOf(settled.answer);
  }
  return {};
};

const explained = (asked: SettledAsk): AskedMatch["questions"][number] => ({
  id: questionIdAt(asked.ask),
  question: questionAt(asked.ask).instructions,
  probabilities: probabilitiesIn(asked),
});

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
  if ("noAnswer" in outcome) {
    const error = noAnswerReason(outcome.noAnswer);
    return { kind: "unanswered", error, reported: outcome.kind === "unreadable" };
  }
  return {
    kind: "answered",
    served: outcome.served,
    cached: pipe(asked, Arr.every(isCached)),
    yes: outcome.yes,
    reported: outcome.kind === "violated",
  };
};

/** @hime5 oxlint-plugin-decision.explain.byte-order-mark */
const BYTE_ORDER_MARK = "\uFEFF";

/** @hime5 oxlint-plugin-decision.explain.first-line */
const FIRST_LINE = 1;

/** @hime5 oxlint-plugin-decision.explain.encoder */
const encoder = new TextEncoder();

const columnOf = ({ sourceCode }: Context, { line, column }: Location["start"]): number => {
  const before = Str.takeLeft(column)(sourceCode.lines[Num.decrement(line)] ?? "");
  const mark = pipe(
    Option.liftPredicate(BYTE_ORDER_MARK, () => sourceCode.hasBOM && line === FIRST_LINE),
    Option.getOrElse(() => ""),
  );
  return Num.increment(encoder.encode(`${mark}${before}`).length);
};

const explanationOf = (
  { file, durationMs }: ExplainRun,
  judged: Judged,
  place: Place,
): Explanation => {
  const { match, model, verdictAsk } = judged;
  const { start } = place.loc;
  const asked = Arr.prepend(place.asked, verdictAsk);
  return {
    about: {
      file,
      line: start.line,
      column: columnOf(match.reporter, start),
      rule: match.rule.id,
      model: model.id,
      cutoff: match.rule.cutoff,
      durationMs,
      state: summaryOf(match.snippet),
      questions: pipe(asked, Arr.map(explained)),
    },
    outcome: explainedOutcomeOf(judged, asked),
  };
};

export const explainerFor = (run: ExplainRun): Effect.Effect<Explainer> =>
  Effect.map(
    printFor(run.setting),
    Option.match({
      onNone: (): Explainer => () => Effect.void,
      onSome:
        (print): Explainer =>
        (judged, place) =>
          Console.error(print(explanationOf(run, judged, place))),
    }),
  );
