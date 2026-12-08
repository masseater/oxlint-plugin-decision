import type { Location } from "@oxlint/plugins";
import { Array as Arr, Option, pipe } from "effect";

import {
  BOOLEAN_ANSWER,
  buildRequest,
  isReported,
  missingEnvOf,
  nowMs,
  refAt,
  resolveModel,
} from "#/decision/index.ts";
import type { DecisionProvider, Match, ModelRef, RuleLocation } from "#/decision/index.ts";

import { inputOf, locateMatch, verdictsOf } from "./locate.ts";
import type { Asking } from "./locate.ts";

/**
 * Index of the only match in a single-text request, whose verdict is read back.
 * @hime5 oxlint-plugin-decision.judge-text.first-match
 */
const FIRST_MATCH = 0;

/**
 * Zero-width location at the start of a file, used because judged text has no node position.
 * @hime5 oxlint-plugin-decision.judge-text.file-start
 */
const FILE_START: Location = { start: { line: 1, column: 0 }, end: { line: 1, column: 0 } };

/**
 * Follow-up question and cutoff that pick the offending line when a text rule gives none of its
 * own.
 * @hime5 oxlint-plugin-decision.judge-text.default-location
 */
const DEFAULT_LOCATION: RuleLocation = {
  question: "Select the line that holds the text which breaks the rule.",
  cutoff: 0.5,
};

/**
 * A yes-or-no rule asked of a whole text outside the linter, with its cutoff and optional
 * line-locating question.
 * @internal
 */
export interface TextRule {
  readonly id: string;
  readonly question: string;
  readonly cutoff: number;
  readonly location?: RuleLocation;
}

/**
 * A text to judge together with the rule, the model id to ask and the time allowed.
 * @internal
 */
export interface JudgeTextInput {
  readonly rule: TextRule;
  readonly text: string;
  readonly model: string;
  readonly timeoutMs: number;
}

/**
 * Outcome of judging a text: a violation at a line, a pass, or unknown with the reason no answer
 * was reached.
 * @internal
 */
export type JudgedText =
  | { readonly status: "violation"; readonly line: number }
  | { readonly status: "pass" }
  | { readonly status: "unknown"; readonly reason: string };

/** Builds the unknown outcome with the reason judging could not finish. */
const unknownBecause = (reason: string): JudgedText => ({ status: "unknown", reason });

/** Turns a text rule and its text into a file-level match the decision request can carry. */
const matchOf = ({ rule, text }: JudgeTextInput, model: ModelRef): Match => ({
  rule: {
    id: rule.id,
    target: "file",
    question: rule.question,
    cutoff: rule.cutoff,
    location: rule.location ?? DEFAULT_LOCATION,
    answer: BOOLEAN_ANSWER,
    models: [model],
  },
  snippet: text,
  truncated: false,
  loc: FILE_START,
});

/**
 * Asks one model whether the text breaks the rule and, when it does, which line holds the problem.
 */
const judgeWith = (input: JudgeTextInput, model: ModelRef): JudgedText => {
  const match = matchOf(input, model);
  const request = buildRequest(model.model, [match]);
  const asking: Asking = { model, deadline: nowMs() + input.timeoutMs };
  const decided = verdictsOf(model.provider.decide(inputOf(asking, request)), request);
  if (!decided.ok) {
    return unknownBecause(decided.reason);
  }
  const ref = refAt(FIRST_MATCH);
  return Option.match(Option.fromUndefinedOr(decided.verdicts.results[ref]), {
    onNone: () => unknownBecause("the decision model returned no answer"),
    onSome: (verdict): JudgedText => {
      if (!isReported(match.rule, verdict)) {
        return { status: "pass" };
      }
      const located = locateMatch(asking, match, { ref, verdicts: decided.verdicts, request });
      return { status: "violation", line: located.loc.start.line };
    },
  });
};

/**
 * Judges a text against a rule with the given providers, reporting unknown when the provider's
 * environment variables are missing.
 * @internal
 */
export const judgeTextWith =
  (providers: Readonly<Record<string, DecisionProvider>>) =>
  (input: JudgeTextInput): JudgedText => {
    const model = resolveModel(input.model, providers);
    const missing = missingEnvOf(model.provider);
    if (Arr.isReadonlyArrayNonEmpty(missing)) {
      return unknownBecause(`${pipe(missing, Arr.join(", "))} is not set`);
    }
    return judgeWith(input, model);
  };
