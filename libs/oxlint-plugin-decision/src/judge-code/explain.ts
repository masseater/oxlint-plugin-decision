import type { Location } from "@oxlint/plugins";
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
import type { ExplainQuestion, Explanation } from "./explain-text.ts";
import { verdictIn } from "./judge-matches.ts";
import type { AskedAbout, Judged } from "./judge-matches.ts";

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

/** @hime5 oxlint-plugin-decision.explain.outcome */
export interface Outcome {
  readonly loc: Location;
  readonly reported: boolean;
}

/** @hime5 oxlint-plugin-decision.explain.explainer */
export interface Explainer {
  readonly outcome: (judged: Judged, outcome: Outcome) => void;
  readonly failure: (judged: Judged, reason: string) => void;
}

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

const summaryOf = (text: string): Explanation["state"] => ({
  chars: text.length,
  head: Str.slice(START, STATE_HEAD_CHARS)(Str.trim(Str.replaceAll(/\s+/gu, " ")(text))),
});

const askedAbout = ({ verdict, line }: Judged): readonly AskedAbout[] => [
  verdict,
  ...Option.toArray(line),
];

type Base = Omit<Explanation, "served" | "cached" | "verdict" | "reported" | "error">;

const baseOf = (run: ExplainRun, judged: Judged, loc: Location): Base => ({
  file: relativeTo(run.cwd, run.filename),
  line: loc.start.line,
  column: loc.start.column + COLUMN_BASE,
  rule: judged.match.rule.id,
  model: judged.model.id,
  cutoff: judged.match.rule.cutoff,
  durationMs: run.durationMs,
  state: summaryOf(judged.match.snippet),
  questions: pipe(askedAbout(judged), Arr.map(explained(judged.index))),
});

const servedBy = ({ model, verdict: { settled } }: Judged): Pick<Explanation, "served"> => {
  if (settled.ok) {
    return { served: `${model.provider.name}/${settled.model}` };
  }
  return {};
};

const isCached = (judged: Judged): boolean =>
  pipe(
    askedAbout(judged),
    Arr.every(({ settled }) => settled.ok && settled.cached),
  );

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
  return {
    outcome: (judged, { loc, reported }): void => {
      print({
        ...baseOf(run, judged, loc),
        ...servedBy(judged),
        cached: isCached(judged),
        ...Option.match(verdictIn(judged.verdict), {
          onNone: () => ({}),
          onSome: (verdict) => ({ verdict }),
        }),
        reported,
      });
    },
    failure: (judged, reason): void => {
      print({ ...baseOf(run, judged, judged.match.loc), reported: false, error: reason });
    },
  };
};

/** @hime5 oxlint-plugin-decision.explain.silent */
const SILENT: Explainer = { outcome: Fn.constVoid, failure: Fn.constVoid };

export const explainerFor = (run: ExplainRun): Explainer =>
  Match.value(explainModeOf(run.setting)).pipe(
    Match.when("off", () => SILENT),
    Match.orElse((mode) => explaining(run, mode)),
  );
