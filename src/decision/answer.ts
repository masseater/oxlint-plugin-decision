import { Option, Result, Schema, Record as Rec, Function as Fn } from "effect";

import { Probability, RuleAnswerSchema } from "./schema.ts";
import type {
  Answer,
  ChoiceAnswer,
  NoulAnswer,
  Question,
  RuleAnswer,
  Severity,
  Verdict,
} from "./types.ts";

/** @hime5 oxlint-plugin-decision.answer.data-first-arity Argument count at which the answer helpers are called data-first, so Function.dual can tell that call from the curried form. */
const DATA_FIRST_ARITY = 2;

/** @hime5 oxlint-plugin-decision.answer.yes Verdict label given to a yes-or-no answer, which a boolean rule reports. */
const YES = "yes";

/** @hime5 oxlint-plugin-decision.answer.default-minimum Lowest severity a severity rule reports when it sets no minimum, so mere notes pass silently. */
const DEFAULT_MINIMUM = "warn" satisfies Severity;

/** @hime5 oxlint-plugin-decision.answer.severity-criteria Labels and their meanings offered to the model when it rates how serious a problem is, listed from harmless to clear. */
const SEVERITY_CRITERIA = {
  none: "No problem",
  info: "Worth noting, but not a problem",
  warn: "Likely a problem",
  error: "Clearly a problem",
} as const;

/** @hime5 oxlint-plugin-decision.answer.severity-order Severity labels ranked from least to most serious, used to compare a verdict against a rule's minimum. */
export const SEVERITY_ORDER: readonly string[] = Rec.keys(SEVERITY_CRITERIA);

/** @hime5 oxlint-plugin-decision.answer.boolean-answer Answer setting of a rule that gives none, asking the model a plain yes-or-no question. */
export const BOOLEAN_ANSWER: RuleAnswer = { kind: "boolean" };

const decodeAnswer = Schema.decodeUnknownResult(RuleAnswerSchema);

export const decodeRuleAnswer = (answer: unknown): Result.Result<RuleAnswer, string> => {
  const decoded = decodeAnswer(answer);
  if (Result.isSuccess(decoded)) {
    return Result.succeed(decoded.success);
  }
  return Result.fail(decoded.failure.message);
};

const NoulAnswerSchema = Schema.Struct({ type: Schema.Literal("noul"), noul: Probability });

const ChoiceAnswerSchema = Schema.Struct({
  type: Schema.Literal("choice"),
  choice: Schema.String,
  probabilities: Schema.optional(Schema.Record(Schema.String, Probability)),
} satisfies Partial<Record<keyof ChoiceAnswer, Schema.Top>>);

export const AnswerSchema = Schema.Union([NoulAnswerSchema, ChoiceAnswerSchema]);

const decodeNoul = Schema.decodeOption(NoulAnswerSchema);

const decodeChoice = Schema.decodeOption(ChoiceAnswerSchema);

const isNoul = (answer: Answer): answer is NoulAnswer => answer.type === "noul";

const isChoice = (answer: Answer): answer is ChoiceAnswer => answer.type === "choice";

export const noulOf = (answer: Answer | undefined): Option.Option<NoulAnswer> =>
  Option.fromUndefinedOr(answer).pipe(Option.filter(isNoul), Option.flatMap(decodeNoul));

export const choiceOf = (answer: Answer | undefined): Option.Option<ChoiceAnswer> =>
  Option.fromUndefinedOr(answer).pipe(Option.filter(isChoice), Option.flatMap(decodeChoice));

export const probabilityOfChoice = ({
  choice,
  probabilities,
}: ChoiceAnswer): Option.Option<number> =>
  Option.fromUndefinedOr(probabilities).pipe(
    Option.flatMap((byLabel) => Option.fromUndefinedOr(byLabel[choice])),
  );

export const questionFor: {
  (instructions: string): (answer: RuleAnswer) => Question;
  (answer: RuleAnswer, instructions: string): Question;
} = Fn.dual(DATA_FIRST_ARITY, (answer: RuleAnswer, instructions: string): Question => {
  switch (answer.kind) {
    case "classify": {
      return {
        type: "choice",
        instructions: `${instructions} Select the label that fits best.`,
        criteria: answer.labels,
      };
    }
    case "severity": {
      return {
        type: "choice",
        instructions: `${instructions} Rate how serious the problem is, and select none if there is no problem.`,
        criteria: SEVERITY_CRITERIA,
      };
    }
    case "boolean": {
      return { type: "noul", instructions };
    }
    default: {
      return { type: "noul", instructions };
    }
  }
});

const choiceVerdictOf = (
  criteria: Readonly<Record<string, unknown>>,
  answer: Answer | undefined,
): Option.Option<Verdict> =>
  choiceOf(answer).pipe(
    Option.filter(({ choice }) => Rec.has(criteria, choice)),
    Option.flatMap((chosen) =>
      Option.map(probabilityOfChoice(chosen), (probability) => ({
        answer: chosen.choice,
        probability,
      })),
    ),
  );

export const verdictOf: {
  (answer: Answer | undefined): (question: Question) => Option.Option<Verdict>;
  (question: Question, answer: Answer | undefined): Option.Option<Verdict>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (question: Question, answer: Answer | undefined): Option.Option<Verdict> => {
    if (question.type === "choice") {
      return choiceVerdictOf(question.criteria, answer);
    }
    return noulOf(answer).pipe(Option.map(({ noul }) => ({ answer: YES, probability: noul })));
  },
);

const severityMatches = (
  { minimum = DEFAULT_MINIMUM }: { readonly minimum?: Severity },
  label: string,
): boolean => SEVERITY_ORDER.indexOf(label) >= SEVERITY_ORDER.indexOf(minimum);

const answerMatches = (answer: RuleAnswer, label: string): boolean => {
  switch (answer.kind) {
    case "classify": {
      return answer.report.includes(label);
    }
    case "severity": {
      return severityMatches(answer, label);
    }
    case "boolean": {
      return label === YES;
    }
    default: {
      return false;
    }
  }
};

export const isReported: {
  (verdict: Verdict): (rule: { readonly answer: RuleAnswer; readonly cutoff: number }) => boolean;
  (rule: { readonly answer: RuleAnswer; readonly cutoff: number }, verdict: Verdict): boolean;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (rule: { readonly answer: RuleAnswer; readonly cutoff: number }, verdict: Verdict): boolean =>
    verdict.probability >= rule.cutoff && answerMatches(rule.answer, verdict.answer),
);
