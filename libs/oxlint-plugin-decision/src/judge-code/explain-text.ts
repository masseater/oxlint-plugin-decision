import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Boolean as Bool, Record as Rec, pipe } from "effect";

import { PREFIX } from "#/decision/index.ts";

/** @hime5 oxlint-plugin-decision.explain-text.decimals */
const DECIMALS = 2;

/** @hime5 oxlint-plugin-decision.explain-text.explain-question */
export interface ExplainQuestion {
  readonly id: string;
  readonly question: string;
  readonly probabilities: Readonly<Record<string, number>>;
}

/** @hime5 oxlint-plugin-decision.explain-text.asked-match */
export interface AskedMatch {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly rule: string;
  readonly model: string;
  readonly cutoff: number;
  readonly durationMs: number;
  readonly state: { readonly chars: number; readonly head: string };
  readonly questions: readonly ExplainQuestion[];
}

/** @hime5 oxlint-plugin-decision.explain-text.explained-answer */
export interface ExplainedAnswer {
  readonly served: string;
  readonly cached: boolean;
  readonly yes: number;
  readonly reported: boolean;
}

/** @hime5 oxlint-plugin-decision.explain-text.explained-failure */
export interface ExplainedFailure {
  readonly error: string;
  readonly reported: false;
}

/** @hime5 oxlint-plugin-decision.explain-text.explanation */
export type Explanation = AskedMatch & (ExplainedAnswer | ExplainedFailure);

const fixed = (value: number): string => value.toFixed(DECIMALS);

const probabilitiesText = (probabilities: Readonly<Record<string, number>>): string =>
  Arr.match(Rec.toEntries(probabilities), {
    onEmpty: () => "(no answer)",
    onNonEmpty: (entries) =>
      pipe(
        entries,
        Arr.map(([label, value]) => `${label}=${fixed(value)}`),
        Arr.join(" "),
      ),
  });

const servedText = (explanation: Explanation): string => {
  if ("error" in explanation) {
    return "";
  }
  const cached = Bool.match(explanation.cached, { onTrue: () => "yes", onFalse: () => "no" });
  return ` (served ${explanation.served}) cached=${cached}`;
};

const verdictText = (explanation: Explanation): string => {
  if ("error" in explanation) {
    return `error: ${explanation.error}`;
  }
  const { yes, cutoff, reported } = explanation;
  const outcome = Bool.match(reported, { onTrue: () => "reported", onFalse: () => "not reported" });
  return `yes ${fixed(yes)}, cutoff ${fixed(cutoff)}, ${outcome}`;
};

export const asText = (explanation: Explanation): string =>
  pipe(
    [
      `${PREFIX} explain: ${explanation.file}:${String(explanation.line)}:${String(explanation.column)} [${explanation.rule}] ${explanation.model}${servedText(explanation)} ${String(explanation.durationMs)}ms`,
      `  state: ${String(explanation.state.chars)} chars ${toJson(explanation.state.head)}`,
      ...pipe(
        explanation.questions,
        Arr.map(
          ({ id, question, probabilities }) =>
            `  ${id}: ${probabilitiesText(probabilities)}\n    ${question}`,
        ),
      ),
      `  verdict: ${verdictText(explanation)}`,
    ],
    Arr.join("\n"),
  );
