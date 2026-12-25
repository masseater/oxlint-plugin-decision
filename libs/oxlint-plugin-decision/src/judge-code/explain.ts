import { toJson } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Boolean as Bool,
  Console,
  Effect,
  Function as Fn,
  Match,
  Option,
  String as Str,
  pipe,
} from "effect";

import { envOf, isOffValue, questionAt } from "#/decision/index.ts";
import type { ExplainSetting, Settled } from "#/decision/index.ts";
import { probabilitiesOf as probabilitiesIn } from "#/read-answer.ts";

import { asText } from "./explain-text.ts";
import type { AskedMatch, ExplainQuestion, Explanation } from "./explain-text.ts";
import type { AskedAbout, Judged } from "./judge-matches.ts";
import type { Place } from "./locate.ts";

type ExplainFormat = Extract<ExplainSetting, string>;

/** @hime5 oxlint-plugin-decision.explain.explain-mode */
type ExplainMode = "off" | ExplainFormat;

/** @hime5 oxlint-plugin-decision.explain.env-var */
const EXPLAIN_ENV = "OXLINT_DECISION_EXPLAIN";

/** @hime5 oxlint-plugin-decision.explain.state-head-chars */
const STATE_HEAD_CHARS = 60;

/** @hime5 oxlint-plugin-decision.explain.first */
const FIRST = 1;

/** @hime5 oxlint-plugin-decision.explain.start */
const START = 0;

/** @hime5 oxlint-plugin-decision.explain.column-base */
const COLUMN_BASE = 1;

/** @hime5 oxlint-plugin-decision.explain.explainer */
export type Explainer = (judged: Judged, place: Place) => void;

/** @hime5 oxlint-plugin-decision.explain.explain-run */
export interface ExplainRun {
  readonly setting: ExplainSetting;
  readonly cwd: string;
  readonly filename: string;
  readonly durationMs: number;
}

const hasLeadingSeparator = (rest: string): boolean =>
  Str.startsWith("/")(rest) || Str.startsWith("\\")(rest);

const relativeTo = (root: string, filename: string): string =>
  Bool.match(
    Str.isNonEmpty(root) &&
      Str.startsWith(root)(filename) &&
      hasLeadingSeparator(Str.slice(root.length)(filename)),
    {
      onTrue: () => Str.slice(root.length + FIRST)(filename),
      onFalse: () => filename,
    },
  );

const fromSetting = (setting: ExplainSetting): ExplainMode =>
  Match.value(setting).pipe(
    Match.when("json", (): ExplainMode => "json"),
    Match.when(true, (): ExplainMode => "text"),
    Match.when("text", (): ExplainMode => "text"),
    Match.orElse((): ExplainMode => "off"),
  );

const fromEnv = (value: string): ExplainMode =>
  Match.value(Str.toLowerCase(value)).pipe(
    Match.when("json", (): ExplainMode => "json"),
    Match.when(isOffValue, (): ExplainMode => "off"),
    Match.orElse((): ExplainMode => "text"),
  );

const explainModeOf = (setting: ExplainSetting): ExplainMode =>
  Option.match(envOf(EXPLAIN_ENV), { onNone: () => fromSetting(setting), onSome: fromEnv });

const probabilitiesOf = (settled: Settled): Readonly<Record<string, number>> => {
  if (settled.ok) {
    return Option.getOrElse(probabilitiesIn(settled.answer), () => ({}));
  }
  return {};
};

const explained =
  (index: number) =>
  ({ ask, settled }: AskedAbout): ExplainQuestion => {
    const snippet = `s${String(index)}`;
    const { instructions } = questionAt(ask, { snippet, context: `c${String(index)}` });
    return {
      id: Match.value(ask.about.kind).pipe(
        Match.when("line", () => `${snippet}_location`),
        Match.orElse(() => snippet),
      ),
      question: instructions,
      probabilities: probabilitiesOf(settled),
    };
  };

const summaryOf = (text: string): AskedMatch["state"] => ({
  chars: text.length,
  head: Str.slice(START, STATE_HEAD_CHARS)(Str.trim(Str.replaceAll(/\s+/gu, " ")(text))),
});

const isCached = ({ settled }: AskedAbout): boolean => settled.ok && settled.cached;

const explanationOf = (
  run: ExplainRun,
  { match, model, index, verdict, outcome }: Judged,
  { loc, asked }: Place,
): Explanation => {
  const all = Arr.prepend(asked, verdict);
  const about: AskedMatch = {
    file: relativeTo(run.cwd, run.filename),
    line: loc.start.line,
    column: loc.start.column + COLUMN_BASE,
    rule: match.rule.id,
    model: model.id,
    cutoff: match.rule.cutoff,
    durationMs: run.durationMs,
    state: summaryOf(match.snippet),
    questions: pipe(all, Arr.map(explained(index))),
  };
  if (outcome.kind === "unanswered") {
    return { ...about, error: outcome.reason, reported: false };
  }
  return {
    ...about,
    served: outcome.served,
    cached: pipe(all, Arr.every(isCached)),
    yes: outcome.yes,
    reported: outcome.kind === "violated",
  };
};

const printerFor =
  (mode: ExplainFormat) =>
  (explanation: Explanation): void => {
    const line = Bool.match(mode === "json", {
      onTrue: () => toJson(explanation),
      onFalse: () => asText(explanation),
    });
    Effect.runFork(Console.error(line));
  };

const explaining = (run: ExplainRun, mode: ExplainFormat): Explainer => {
  const print = printerFor(mode);
  return (judged, place): void => {
    print(explanationOf(run, judged, place));
  };
};

export const explainerFor = (run: ExplainRun): Explainer =>
  Match.value(explainModeOf(run.setting)).pipe(
    Match.when("off", (): Explainer => Fn.constVoid),
    Match.orElse((mode) => explaining(run, mode)),
  );
