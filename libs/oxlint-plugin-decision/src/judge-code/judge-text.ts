import type { Location } from "@oxlint/plugins";
import { Array as Arr, Option, pipe } from "effect";

import {
  BOOLEAN_ANSWER,
  buildRequest,
  CiBehaviorSchema,
  cutoffOf,
  isReported,
  isSwitchedOff,
  missingEnvOf,
  nowMs,
  OFF_IN_CI,
  offInCi,
  refAt,
  resolveModel,
  SWITCHED_OFF_NOTICE,
  TargetSchema,
} from "#/decision/index.ts";
import type {
  CiBehavior,
  DecisionProvider,
  Match,
  ModelRef,
  ResolvedLocation,
  RuleLocation,
} from "#/decision/index.ts";

import { inputOf, locateMatch, verdictsOf } from "./locate.ts";
import type { Asking } from "./locate.ts";

/** @hime5 oxlint-plugin-decision.judge-text.first-match */
const FIRST_MATCH = 0;

/** @hime5 oxlint-plugin-decision.judge-text.file-start */
const FILE_START: Location = { start: { line: 1, column: 0 }, end: { line: 1, column: 0 } };

/** @hime5 oxlint-plugin-decision.judge-text.default-location */
const DEFAULT_LOCATION: ResolvedLocation = {
  question: "Select the line that holds the text which breaks the rule.",
  cutoff: 0.5,
};

/**
 * @hime5 oxlint-plugin-decision.judge-text.text-rule
 * @internal
 */
export interface TextRule {
  readonly id: string;
  readonly question: string;
  readonly cutoffOffset?: number;
  readonly location?: RuleLocation;
}

/**
 * @hime5 oxlint-plugin-decision.judge-text.judge-text-input
 * @internal
 */
export interface JudgeTextInput {
  readonly rule: TextRule;
  readonly text: string;
  readonly model: string;
  readonly timeoutMs: number;
  readonly ci?: CiBehavior;
}

/**
 * @hime5 oxlint-plugin-decision.judge-text.judged-text
 * @internal
 */
export type JudgedText =
  | { readonly status: "violation"; readonly line: number }
  | { readonly status: "pass" }
  | { readonly status: "unknown"; readonly reason: string };

const unknownBecause = (reason: string): JudgedText => ({ status: "unknown", reason });

const resolvedLocation = (location: RuleLocation | undefined): ResolvedLocation =>
  Option.match(Option.fromUndefinedOr(location), {
    onNone: () => DEFAULT_LOCATION,
    onSome: ({ question, cutoffOffset }) => ({ question, cutoff: cutoffOf(cutoffOffset) }),
  });

const matchOf = ({ rule, text }: JudgeTextInput, model: ModelRef): Match => ({
  rule: {
    id: rule.id,
    target: TargetSchema.enums.file,
    question: rule.question,
    cutoff: cutoffOf(rule.cutoffOffset),
    location: resolvedLocation(rule.location),
    answer: BOOLEAN_ANSWER,
    models: [model],
  },
  snippet: text,
  truncated: false,
  loc: FILE_START,
});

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

/** @internal */
export const judgeTextWith =
  (providers: Readonly<Record<string, DecisionProvider>>) =>
  (input: JudgeTextInput): JudgedText => {
    const ci = Option.getOrElse(
      Option.fromUndefinedOr(input.ci),
      (): CiBehavior => CiBehaviorSchema.enums.off,
    );
    if (isSwitchedOff()) {
      return unknownBecause(SWITCHED_OFF_NOTICE);
    }
    if (offInCi({ ci })) {
      return unknownBecause(OFF_IN_CI);
    }
    const model = resolveModel(input.model, providers);
    const missing = missingEnvOf(model.provider);
    if (Arr.isReadonlyArrayNonEmpty(missing)) {
      return unknownBecause(`${pipe(missing, Arr.join(", "))} is not set`);
    }
    return judgeWith(input, model);
  };
