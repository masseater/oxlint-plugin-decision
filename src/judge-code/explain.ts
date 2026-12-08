import type { Location } from "@oxlint/plugins";
import { toJson } from "@r_masseater/node-repo/text";
import {
  Array as Arr,
  Boolean as Bool,
  Console,
  Effect,
  Function as Fn,
  Match,
  Option,
  Predicate,
  String as Str,
  Record as Rec,
  pipe,
} from "effect";

import { refAt, envOf, snippetRequestsFor } from "#/decision/index.ts";
import type {
  Answer,
  Answers,
  DecisionRequest,
  ExplainSetting,
  Match as RuleMatch,
  Question,
  Verdict,
  WireRequest,
} from "#/decision/index.ts";

import { asText } from "./explain-text.ts";
import type { Explanation } from "./explain-text.ts";

type ExplainFormat = Extract<ExplainSetting, string>;

type ExplainMode = "off" | ExplainFormat;

/** @hime5 oxlint-plugin-decision.explain.env-var Environment variable that overrides the configured explanation output for one run. */
const EXPLAIN_ENV = "OXLINT_DECISION_EXPLAIN";

/** @hime5 oxlint-plugin-decision.explain.off-values Values of the environment override that turn explanations off. */
const OFF_VALUES: ReadonlySet<string> = new Set(["0", "false", "off", "no"]);

/** @hime5 oxlint-plugin-decision.explain.state-head-chars How many characters of the sent code an explanation shows as a preview. */
const STATE_HEAD_CHARS = 60;

/** @hime5 oxlint-plugin-decision.explain.option-separator Separator between a snippet reference and an option in a question id, used to find the questions about one match. */
const OPTION_SEPARATOR = "__";

/** @hime5 oxlint-plugin-decision.explain.first Count of leading parts or characters to take, used for the snippet part of a question id and the path separator. */
const FIRST = 1;

/** @hime5 oxlint-plugin-decision.explain.start Offset at which the preview of the sent code begins. */
const START = 0;

/** @hime5 oxlint-plugin-decision.explain.column-base Offset that turns oxlint's zero-based columns into the one-based columns editors show. */
const COLUMN_BASE = 1;

export interface Outcome {
  readonly served: string;
  readonly answers: Answers;
  readonly cached: boolean | undefined;
  readonly verdict: Option.Option<Verdict>;
  readonly reported: boolean;
}

export interface Explainer {
  readonly outcome: (match: RuleMatch, at: Placed, outcome: Outcome) => void;
  readonly failure: (matches: readonly RuleMatch[], reason: string) => void;
}

export interface Placed {
  readonly ref: string;
  readonly loc: Location;
}

export interface ExplainPass {
  readonly setting: ExplainSetting;
  readonly cwd: string;
  readonly filename: string;
  readonly model: string;
  readonly request: DecisionRequest;
  readonly durationMs: number;
}

/** @hime5 oxlint-plugin-decision.explain.path-separator Matches a leading path separator, to cut the working directory off a file path. */
const SEPARATOR = /^[/\\]/u;

const relativeTo = (root: string, filename: string): string =>
  Bool.match(
    Str.isNonEmpty(root) &&
      Str.startsWith(root)(filename) &&
      SEPARATOR.test(Str.slice(root.length)(filename)),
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
    Match.when(
      (lower) => OFF_VALUES.has(lower),
      (): ExplainMode => "off",
    ),
    Match.orElse((): ExplainMode => "text"),
  );

const explainModeOf = (setting: ExplainSetting): ExplainMode =>
  Option.match(envOf(EXPLAIN_ENV), { onNone: () => fromSetting(setting), onSome: fromEnv });

const probabilitiesIn = (answer: Answer): Option.Option<Readonly<Record<string, number>>> => {
  if (answer.type === "noul") {
    return Option.some({ yes: answer.noul });
  }
  return Option.fromUndefinedOr(answer.probabilities);
};

const probabilitiesOf = (answer: Answer | undefined): Readonly<Record<string, number>> =>
  Option.fromUndefinedOr(answer).pipe(
    Option.flatMap(probabilitiesIn),
    Option.getOrElse(() => ({})),
  );

const asksAbout = (ref: string, id: string): boolean =>
  pipe(Str.split(id, OPTION_SEPARATOR), Arr.take(FIRST), Arr.contains(ref));

const askedAbout =
  (ref: string) =>
  (wire: WireRequest): readonly (readonly [string, Question])[] =>
    pipe(
      Rec.toEntries(wire.questions),
      Arr.filter(([id]) => asksAbout(ref, id)),
    );

const sentFor = (
  sent: readonly WireRequest[],
  ref: string,
): readonly (readonly [string, Question])[] => pipe(sent, Arr.flatMap(askedAbout(ref)));

const stateTextOf = (sent: readonly WireRequest[], ref: string, snippet: string): string =>
  Arr.findFirst(sent, (wire) => Arr.isReadonlyArrayNonEmpty(askedAbout(ref)(wire))).pipe(
    Option.map(({ state }) => state),
    Option.filter(Predicate.isString),
    Option.getOrElse(() => snippet),
  );

const summaryOf = (text: string): Explanation["state"] => ({
  chars: text.length,
  head: Str.slice(START, STATE_HEAD_CHARS)(Str.trim(Str.replaceAll(/\s+/gu, " ")(text))),
});

type Base = Pick<
  Explanation,
  "file" | "line" | "column" | "rule" | "model" | "cutoff" | "durationMs" | "state" | "questions"
>;

interface Sent {
  readonly pass: ExplainPass;
  readonly sent: readonly WireRequest[];
}

const baseOf = (
  { pass, sent }: Sent,
  match: RuleMatch,
  { ref, loc }: Placed,
): ((answers: Answers) => Base) => {
  const questions = sentFor(sent, ref);
  return (answers) => ({
    file: relativeTo(pass.cwd, pass.filename),
    line: loc.start.line,
    column: loc.start.column + COLUMN_BASE,
    rule: match.rule.id,
    model: pass.model,
    cutoff: match.rule.cutoff,
    durationMs: pass.durationMs,
    state: summaryOf(stateTextOf(sent, ref, match.snippet)),
    questions: pipe(
      questions,
      Arr.map(([id, question]) => ({
        id,
        question: question.instructions,
        probabilities: probabilitiesOf(answers[id]),
      })),
    ),
  });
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

const explaining = (pass: ExplainPass, mode: ExplainFormat): Explainer => {
  const sent = snippetRequestsFor(pass.request);
  const print = printerFor(mode);
  return {
    outcome: (match, at, { served, answers, cached, verdict, reported }): void => {
      print({
        ...baseOf({ pass, sent }, match, at)(answers),
        served,
        ...Option.match(Option.fromUndefinedOr(cached), {
          onNone: () => ({}),
          onSome: (hit) => ({ cached: hit }),
        }),
        ...Option.match(verdict, { onNone: () => ({}), onSome: (found) => ({ verdict: found }) }),
        reported,
      });
    },
    failure: (matches, reason): void => {
      for (const [index, match] of matches.entries()) {
        const at = { ref: refAt(index), loc: match.loc };
        print({ ...baseOf({ pass, sent }, match, at)({}), reported: false, error: reason });
      }
    },
  };
};

/** @hime5 oxlint-plugin-decision.explain.silent Explainer that ignores everything, used when explanations are off. */
const SILENT: Explainer = { outcome: Fn.constVoid, failure: Fn.constVoid };

export const explainerFor = (pass: ExplainPass): Explainer =>
  Match.value(explainModeOf(pass.setting)).pipe(
    Match.when("off", () => SILENT),
    Match.orElse((mode) => explaining(pass, mode)),
  );
