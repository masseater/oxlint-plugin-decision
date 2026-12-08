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

/** Output formats an explanation can be printed in. */
type ExplainFormat = Extract<ExplainSetting, string>;

/** Whether explanations are printed, and in which format. */
type ExplainMode = "off" | ExplainFormat;

/**
 * Environment variable that overrides the configured explanation output for one run.
 * @hime5 oxlint-plugin-decision.explain.env-var
 */
const EXPLAIN_ENV = "OXLINT_DECISION_EXPLAIN";

/**
 * Values of the environment override that turn explanations off.
 * @hime5 oxlint-plugin-decision.explain.off-values
 */
const OFF_VALUES: ReadonlySet<string> = new Set(["0", "false", "off", "no"]);

/**
 * How many characters of the sent code an explanation shows as a preview.
 * @hime5 oxlint-plugin-decision.explain.state-head-chars
 */
const STATE_HEAD_CHARS = 60;

/**
 * Separator between a snippet reference and an option in a question id, used to find the questions
 * about one match.
 * @hime5 oxlint-plugin-decision.explain.option-separator
 */
const OPTION_SEPARATOR = "__";

/**
 * Count of leading parts or characters to take, used for the snippet part of a question id and the
 * path separator.
 * @hime5 oxlint-plugin-decision.explain.first
 */
const FIRST = 1;

/**
 * Offset at which the preview of the sent code begins.
 * @hime5 oxlint-plugin-decision.explain.start
 */
const START = 0;

/**
 * Offset that turns oxlint's zero-based columns into the one-based columns editors show.
 * @hime5 oxlint-plugin-decision.explain.column-base
 */
const COLUMN_BASE = 1;

/**
 * What happened to one match: the model that served it, its answers, whether it came from cache,
 * the verdict and whether it was reported.
 */
export interface Outcome {
  readonly served: string;
  readonly answers: Answers;
  readonly cached: boolean | undefined;
  readonly verdict: Option.Option<Verdict>;
  readonly reported: boolean;
}

/**
 * Receives the result of every match, or the failure of a batch, so it can be printed for
 * debugging.
 */
export interface Explainer {
  readonly outcome: (match: RuleMatch, at: Placed, outcome: Outcome) => void;
  readonly failure: (matches: readonly RuleMatch[], reason: string) => void;
}

/** A match's snippet reference in the request and its location in the file. */
export interface Placed {
  readonly ref: string;
  readonly loc: Location;
}

/**
 * Everything known about one model request needed to explain its matches: setting, file, model,
 * request and duration.
 */
export interface ExplainPass {
  readonly setting: ExplainSetting;
  readonly cwd: string;
  readonly filename: string;
  readonly model: string;
  readonly request: DecisionRequest;
  readonly durationMs: number;
}

/**
 * Matches a leading path separator, to cut the working directory off a file path.
 * @hime5 oxlint-plugin-decision.explain.path-separator
 */
const SEPARATOR = /^[/\\]/u;

/** Shows a file path relative to the working directory when it lies inside it. */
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

/** Reads the explanation mode from the plugin setting. */
const fromSetting = (setting: ExplainSetting): ExplainMode =>
  Match.value(setting).pipe(
    Match.when("json", (): ExplainMode => "json"),
    Match.when(true, (): ExplainMode => "text"),
    Match.when("text", (): ExplainMode => "text"),
    Match.orElse((): ExplainMode => "off"),
  );

/**
 * Reads the explanation mode from the environment override, treating any value not meaning off or
 * json as text.
 */
const fromEnv = (value: string): ExplainMode =>
  Match.value(Str.toLowerCase(value)).pipe(
    Match.when("json", (): ExplainMode => "json"),
    Match.when(
      (lower) => OFF_VALUES.has(lower),
      (): ExplainMode => "off",
    ),
    Match.orElse((): ExplainMode => "text"),
  );

/** Picks the explanation mode, letting the environment override the setting. */
const explainModeOf = (setting: ExplainSetting): ExplainMode =>
  Option.match(envOf(EXPLAIN_ENV), { onNone: () => fromSetting(setting), onSome: fromEnv });

/**
 * Probabilities a model gave for the options of an answer, treating a yes/no score as the chance of
 * yes.
 */
const probabilitiesIn = (answer: Answer): Option.Option<Readonly<Record<string, number>>> => {
  if (answer.type === "noul") {
    return Option.some({ yes: answer.noul });
  }
  return Option.fromUndefinedOr(answer.probabilities);
};

/** Probabilities of an answer, or none when the question went unanswered. */
const probabilitiesOf = (answer: Answer | undefined): Readonly<Record<string, number>> =>
  Option.fromUndefinedOr(answer).pipe(
    Option.flatMap(probabilitiesIn),
    Option.getOrElse(() => ({})),
  );

/** Tells whether a question id belongs to a given snippet reference. */
const asksAbout = (ref: string, id: string): boolean =>
  pipe(Str.split(id, OPTION_SEPARATOR), Arr.take(FIRST), Arr.contains(ref));

/** Questions in one sent request that concern a given snippet. */
const askedAbout =
  (ref: string) =>
  (wire: WireRequest): readonly (readonly [string, Question])[] =>
    pipe(
      Rec.toEntries(wire.questions),
      Arr.filter(([id]) => asksAbout(ref, id)),
    );

/** Questions across all sent requests that concern a given snippet. */
const sentFor = (
  sent: readonly WireRequest[],
  ref: string,
): readonly (readonly [string, Question])[] => pipe(sent, Arr.flatMap(askedAbout(ref)));

/** Code the model was shown for a snippet, falling back to the snippet itself. */
const stateTextOf = (sent: readonly WireRequest[], ref: string, snippet: string): string =>
  Arr.findFirst(sent, (wire) => Arr.isReadonlyArrayNonEmpty(askedAbout(ref)(wire))).pipe(
    Option.map(({ state }) => state),
    Option.filter(Predicate.isString),
    Option.getOrElse(() => snippet),
  );

/** Length and whitespace-collapsed preview of the code shown to the model. */
const summaryOf = (text: string): Explanation["state"] => ({
  chars: text.length,
  head: Str.slice(START, STATE_HEAD_CHARS)(Str.trim(Str.replaceAll(/\s+/gu, " ")(text))),
});

/** Explanation fields shared by successful and failed matches. */
type Base = Pick<
  Explanation,
  "file" | "line" | "column" | "rule" | "model" | "cutoff" | "durationMs" | "state" | "questions"
>;

/** An explanation pass together with the requests it actually sent. */
interface Sent {
  readonly pass: ExplainPass;
  readonly sent: readonly WireRequest[];
}

/** Builds the shared explanation fields of a match, filled in once its answers are known. */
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

/** Writes an explanation to stderr as JSON or readable text. */
const printerFor =
  (mode: ExplainFormat) =>
  (explanation: Explanation): void => {
    const line = Bool.match(mode === "json", {
      onTrue: () => toJson(explanation),
      onFalse: () => asText(explanation),
    });
    Effect.runFork(Console.error(line));
  };

/** Explainer that prints every outcome and failure of a pass in the chosen format. */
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

/**
 * Explainer that ignores everything, used when explanations are off.
 * @hime5 oxlint-plugin-decision.explain.silent
 */
const SILENT: Explainer = { outcome: Fn.constVoid, failure: Fn.constVoid };

/** Chooses the explainer for a pass from the setting and the environment override. */
export const explainerFor = (pass: ExplainPass): Explainer =>
  Match.value(explainModeOf(pass.setting)).pipe(
    Match.when("off", () => SILENT),
    Match.orElse((mode) => explaining(pass, mode)),
  );
