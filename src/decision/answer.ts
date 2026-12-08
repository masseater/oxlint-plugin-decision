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

/**
 * Argument count at which the answer helpers are called data-first, so Function.dual can tell that
 * call from the curried form.
 * @hime5 oxlint-plugin-decision.answer.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Verdict label given to a yes-or-no answer, which a boolean rule reports.
 * @hime5 oxlint-plugin-decision.answer.yes
 */
const YES = "yes";

/**
 * Lowest severity a severity rule reports when it sets no minimum, so mere notes pass silently.
 * @hime5 oxlint-plugin-decision.answer.default-minimum
 */
const DEFAULT_MINIMUM = "warn" satisfies Severity;

/**
 * Labels and their meanings offered to the model when it rates how serious a problem is, listed
 * from harmless to clear.
 * @hime5 oxlint-plugin-decision.answer.severity-criteria
 */
const SEVERITY_CRITERIA = {
  none: "No problem",
  info: "Worth noting, but not a problem",
  warn: "Likely a problem",
  error: "Clearly a problem",
} as const;

/**
 * Severity labels ranked from least to most serious, used to compare a verdict against a rule's
 * minimum.
 * @hime5 oxlint-plugin-decision.answer.severity-order
 */
export const SEVERITY_ORDER: readonly string[] = Rec.keys(SEVERITY_CRITERIA);

/**
 * Answer setting of a rule that gives none, asking the model a plain yes-or-no question.
 * @hime5 oxlint-plugin-decision.answer.boolean-answer
 */
export const BOOLEAN_ANSWER: RuleAnswer = { kind: "boolean" };

/** Decoder that checks a rule's configured answer setting against its schema. */
const decodeAnswer = Schema.decodeUnknownResult(RuleAnswerSchema);

/**
 * Validates a configured answer setting and returns the schema error message when it is malformed,
 * so options can report it.
 */
export const decodeRuleAnswer = (answer: unknown): Result.Result<RuleAnswer, string> => {
  const decoded = decodeAnswer(answer);
  if (Result.isSuccess(decoded)) {
    return Result.succeed(decoded.success);
  }
  return Result.fail(decoded.failure.message);
};

/** Shape of a yes-or-no reply from the model carrying the probability of yes. */
const NoulAnswerSchema = Schema.Struct({ type: Schema.Literal("noul"), noul: Probability });

/**
 * Shape of a labelled reply from the model with the chosen label and optional probabilities per
 * label.
 */
const ChoiceAnswerSchema = Schema.Struct({
  type: Schema.Literal("choice"),
  choice: Schema.String,
  probabilities: Schema.optional(Schema.Record(Schema.String, Probability)),
} satisfies Partial<Record<keyof ChoiceAnswer, Schema.Top>>);

/** Either reply shape a model may return for a question, used to validate provider responses. */
export const AnswerSchema = Schema.Union([NoulAnswerSchema, ChoiceAnswerSchema]);

/** Validates a reply as a yes-or-no answer, dropping it when its probability is out of range. */
const decodeNoul = Schema.decodeOption(NoulAnswerSchema);

/** Validates a reply as a labelled answer, dropping it when it is malformed. */
const decodeChoice = Schema.decodeOption(ChoiceAnswerSchema);

/** Type guard telling whether a reply is the yes-or-no kind. */
const isNoul = (answer: Answer): answer is NoulAnswer => answer.type === "noul";

/** Type guard telling whether a reply is the labelled kind. */
const isChoice = (answer: Answer): answer is ChoiceAnswer => answer.type === "choice";

/**
 * Valid yes-or-no reply from a possibly missing answer, or nothing when it is absent or of the
 * other kind.
 */
export const noulOf = (answer: Answer | undefined): Option.Option<NoulAnswer> =>
  Option.fromUndefinedOr(answer).pipe(Option.filter(isNoul), Option.flatMap(decodeNoul));

/**
 * Valid labelled reply from a possibly missing answer, or nothing when it is absent or of the other
 * kind.
 */
export const choiceOf = (answer: Answer | undefined): Option.Option<ChoiceAnswer> =>
  Option.fromUndefinedOr(answer).pipe(Option.filter(isChoice), Option.flatMap(decodeChoice));

/** Probability the model gave to the label it chose, when it sent probabilities. */
export const probabilityOfChoice = ({
  choice,
  probabilities,
}: ChoiceAnswer): Option.Option<number> =>
  Option.fromUndefinedOr(probabilities).pipe(
    Option.flatMap((byLabel) => Option.fromUndefinedOr(byLabel[choice])),
  );

/**
 * Turns a rule's instructions and answer setting into the question sent to the model: a label
 * choice, a severity rating or a yes-or-no.
 */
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

/**
 * Verdict from a labelled reply when the chosen label is one of the offered criteria and has a
 * probability.
 */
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

/**
 * Verdict for one question from the model's reply, reading a yes probability or the chosen label
 * and its probability.
 */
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

/** Tells whether a rated severity reaches the rule's minimum. */
const severityMatches = (
  { minimum = DEFAULT_MINIMUM }: { readonly minimum?: Severity },
  label: string,
): boolean => SEVERITY_ORDER.indexOf(label) >= SEVERITY_ORDER.indexOf(minimum);

/**
 * Tells whether a verdict label is one the rule reports: a listed class, a severity at or above the
 * minimum, or yes.
 */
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

/**
 * Decides whether a verdict becomes a lint finding: its probability reaches the rule's cutoff and
 * its label is one the rule reports.
 */
export const isReported: {
  (verdict: Verdict): (rule: { readonly answer: RuleAnswer; readonly cutoff: number }) => boolean;
  (rule: { readonly answer: RuleAnswer; readonly cutoff: number }, verdict: Verdict): boolean;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (rule: { readonly answer: RuleAnswer; readonly cutoff: number }, verdict: Verdict): boolean =>
    verdict.probability >= rule.cutoff && answerMatches(rule.answer, verdict.answer),
);
