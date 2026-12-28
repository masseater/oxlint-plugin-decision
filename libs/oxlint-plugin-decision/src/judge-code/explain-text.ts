import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Boolean as Bool, Record as Rec, pipe } from "effect";

import { TOOL_NAME } from "#/tool-name.ts";

import { twoDecimals } from "./two-decimals.ts";

/** @hime5 oxlint-plugin-decision.explain-text.explain-question */
interface ExplainQuestion {
  readonly id: string;
  readonly question: string;
  readonly probabilities: Readonly<Record<string, number>>;
}

/** @hime5 oxlint-plugin-decision.explain-text.asked-match */
interface AskedMatch {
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

/** @hime5 oxlint-plugin-decision.explain-text.explained-outcome */
type ExplainedOutcome =
  | {
      readonly kind: "answered";
      readonly served: string;
      readonly cached: boolean;
      readonly yes: number;
      readonly reported: boolean;
    }
  | { readonly kind: "unanswered"; readonly error: string };

/** @hime5 oxlint-plugin-decision.explain-text.explanation */
export interface Explanation {
  readonly about: AskedMatch;
  readonly outcome: ExplainedOutcome;
}

const probabilitiesText = (probabilities: Readonly<Record<string, number>>): string =>
  Arr.match(Rec.toEntries(probabilities), {
    onEmpty: () => "(no answer)",
    onNonEmpty: (entries) =>
      pipe(
        entries,
        Arr.map(([label, value]) => `${label}=${twoDecimals(value)}`),
        Arr.join(" "),
      ),
  });

const servedText = (outcome: ExplainedOutcome): string => {
  if (outcome.kind === "unanswered") {
    return "";
  }
  const served = ` (served ${outcome.served})`;
  return Bool.match(outcome.cached, {
    onTrue: () => `${served} cached=yes`,
    onFalse: () => `${served} cached=no`,
  });
};

const verdictText = ({ about, outcome }: Explanation): string => {
  if (outcome.kind === "unanswered") {
    return `error: ${outcome.error}`;
  }
  const reported = Bool.match(outcome.reported, {
    onTrue: () => "reported",
    onFalse: () => "not reported",
  });
  return `yes ${twoDecimals(outcome.yes)}, cutoff ${twoDecimals(about.cutoff)}, ${reported}`;
};

const asText = (explanation: Explanation): string => {
  const { about, outcome } = explanation;
  return pipe(
    [
      `${TOOL_NAME} explain: ${about.file}:${String(about.line)}:${String(about.column)} [${about.rule}] ${about.model}${servedText(outcome)} ${String(about.durationMs)}ms`,
      `  state: ${String(about.state.chars)} chars ${toJson(about.state.head)}`,
      ...pipe(
        about.questions,
        Arr.map(
          ({ id, question, probabilities }) =>
            `  ${id}: ${probabilitiesText(probabilities)}\n    ${question}`,
        ),
      ),
      `  verdict: ${verdictText(explanation)}`,
    ],
    Arr.join("\n"),
  );
};

const asJson = ({ about, outcome }: Explanation): string => {
  if (outcome.kind === "unanswered") {
    return toJson({ ...about, error: outcome.error, reported: false });
  }
  const { served, cached, yes, reported } = outcome;
  return toJson({ ...about, served, cached, yes, reported });
};

/** @hime5 oxlint-plugin-decision.explain-text.printed */
export const PRINTED = { text: asText, json: asJson } as const;
