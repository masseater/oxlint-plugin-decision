import type { Location } from "@oxlint/plugins";
import { Array as Arr, Option, Schema, pipe } from "effect";

import {
  BOOLEAN_ANSWER,
  CiBehaviorSchema,
  CutoffOffset,
  LocationSchema,
  PositiveInt,
  STRICT,
  TargetSchema,
  checked,
  cutoffOf,
  isReported,
  isSwitchedOff,
  missingEnvOf,
  OFF_IN_CI,
  offInCi,
  resolveModel,
  SWITCHED_OFF_NOTICE,
} from "#/decision/index.ts";
import type {
  CiBehavior,
  DecisionProvider,
  Match,
  ModelRef,
  ResolvedLocation,
  RuleLocation,
} from "#/decision/index.ts";
import { startAsking } from "#/settle-asks/index.ts";
import type { Asking } from "#/settle-asks/index.ts";

import { judgeMatches, verdictIn } from "./judge-matches.ts";
import type { Judged } from "./judge-matches.ts";
import { locateMatch } from "./locate.ts";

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

/** @hime5 oxlint-plugin-decision.judge-text.input-schema */
const InputSchema = Schema.Struct({
  rule: Schema.Struct({
    id: Schema.NonEmptyString,
    question: Schema.NonEmptyString,
    cutoffOffset: Schema.optional(CutoffOffset),
    location: Schema.optional(LocationSchema),
  }),
  text: Schema.String,
  model: Schema.String,
  timeoutMs: PositiveInt,
  ci: Schema.optional(CiBehaviorSchema),
});

const decodeInput = Schema.decodeUnknownResult(InputSchema, STRICT);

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

const judgedText = (asking: Asking, judged: Judged): JudgedText => {
  const { match, verdict } = judged;
  if (!verdict.settled.ok) {
    return unknownBecause(verdict.settled.reason);
  }
  if (!Option.exists(verdictIn(verdict), (found) => isReported(match.rule, found))) {
    return { status: "pass" };
  }
  return { status: "violation", line: locateMatch(asking, judged).loc.start.line };
};

const judgeWith = (input: JudgeTextInput, model: ModelRef): JudgedText => {
  const asking = startAsking({ cwd: globalThis.process.cwd(), timeoutMs: input.timeoutMs });
  return pipe(
    judgeMatches(asking, [{ model, matches: [matchOf(input, model)] }]),
    Arr.head,
    Option.match({
      onNone: () => unknownBecause("the decision model returned no answer"),
      onSome: (judged) => judgedText(asking, judged),
    }),
  );
};

/** @internal */
export const judgeTextWith =
  (providers: Readonly<Record<string, DecisionProvider>>) =>
  (input: JudgeTextInput): JudgedText => {
    checked(decodeInput, input, "judgeText input");
    const model = resolveModel(input.model, providers);
    if (isSwitchedOff()) {
      return unknownBecause(SWITCHED_OFF_NOTICE);
    }
    if (offInCi({ ci: input.ci ?? CiBehaviorSchema.enums.off })) {
      return unknownBecause(OFF_IN_CI);
    }
    const missing = missingEnvOf(model.provider);
    if (Arr.isReadonlyArrayNonEmpty(missing)) {
      return unknownBecause(`${pipe(missing, Arr.join(", "))} is not set`);
    }
    return judgeWith(input, model);
  };
