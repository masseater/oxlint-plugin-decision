import { toJson } from "@r_masseater/node-repo/text";
import { Array as Arr, Boolean as Bool, Option, Predicate, Record as Rec, pipe } from "effect";

import { PREFIX } from "#/decision/index.ts";
import type { Verdict } from "#/decision/index.ts";

/**
 * Decimal places shown for probabilities and cutoffs in an explanation.
 * @hime5 oxlint-plugin-decision.explain-text.decimals
 */
const DECIMALS = 2;

/**
 * One question asked of the decision model about a piece of code, with the probability of each
 * answer.
 */
export interface ExplainQuestion {
  readonly id: string;
  readonly question: string;
  readonly probabilities: Readonly<Record<string, number>>;
}

/**
 * Everything recorded about one model judgment of code: location, rule, model, timing, questions
 * and the verdict.
 */
export interface Explanation {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly rule: string;
  readonly model: string;
  readonly served?: string;
  readonly cutoff: number;
  readonly cached?: boolean;
  readonly durationMs: number;
  readonly state: { readonly chars: number; readonly head: string };
  readonly questions: readonly ExplainQuestion[];
  readonly verdict?: Verdict;
  readonly reported: boolean;
  readonly error?: string;
}

/** Formats a probability with the fixed number of decimals. */
const fixed = (value: number): string => value.toFixed(DECIMALS);

/** Says whether the judgment came from the cache: yes, no or unknown. */
const cachedText = (cached: boolean | undefined): string =>
  Option.match(Option.fromUndefinedOr(cached), {
    onNone: () => "unknown",
    onSome: (hit) => Bool.match(hit, { onTrue: () => "yes", onFalse: () => "no" }),
  });

/** Lists the answer probabilities of a question, or notes that the model gave none. */
const probabilitiesText = (probabilities: Readonly<Record<string, number>>): string =>
  Option.match(
    Arr.match(Rec.toEntries(probabilities), {
      onEmpty: () => Option.none<string>(),
      onNonEmpty: (entries) =>
        Option.some(
          pipe(
            entries,
            Arr.map(([label, value]) => `${label}=${fixed(value)}`),
            Arr.join(" "),
          ),
        ),
    }),
    { onNone: () => "(no answer)", onSome: (text) => text },
  );

/**
 * Summarizes the outcome of a judgment: the error, or the answer, its probability, the cutoff and
 * whether it was reported.
 */
const verdictText = (explanation: Explanation): string => {
  if (Predicate.isNotUndefined(explanation.error)) {
    return `error: ${explanation.error}`;
  }
  const outcome = Bool.match(explanation.reported, {
    onTrue: () => "reported",
    onFalse: () => "not reported",
  });
  const cutoff = `cutoff ${fixed(explanation.cutoff)}`;
  return Option.match(Option.fromUndefinedOr(explanation.verdict), {
    onNone: () => `no verdict, ${cutoff}, ${outcome}`,
    onSome: ({ answer, probability }) => `${answer} ${fixed(probability)}, ${cutoff}, ${outcome}`,
  });
};

/** Notes which concrete model served the request when it differs from the one asked for. */
const servedText = (served: string | undefined): string =>
  Option.match(Option.fromUndefinedOr(served), {
    onNone: () => "",
    onSome: (id) => ` (served ${id})`,
  });

/** Renders a judgment explanation as readable lines for the explain output. */
export const asText = (explanation: Explanation): string =>
  pipe(
    [
      `${PREFIX} explain: ${explanation.file}:${String(explanation.line)}:${String(explanation.column)} [${explanation.rule}] ${explanation.model}${servedText(explanation.served)} cached=${cachedText(explanation.cached)} ${String(explanation.durationMs)}ms`,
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
