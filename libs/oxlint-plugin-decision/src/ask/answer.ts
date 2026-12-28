import { Option, Record as Rec, Result, Schema } from "effect";

import type { NoAnswerCause } from "./no-answer.ts";
import { questionAt } from "./question.ts";
import type { Ask } from "./question.ts";

/** @hime5 oxlint-plugin-decision.answer.probability */
const Probability = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }));

/** @hime5 oxlint-plugin-decision.answer.noul-answer */
const NoulAnswer = Schema.Struct({ type: Schema.Literal("noul"), noul: Probability });

/** @hime5 oxlint-plugin-decision.answer.choice-answer */
const ChoiceAnswer = Schema.Struct({
  type: Schema.Literal("choice"),
  choice: Schema.String,
  probabilities: Schema.Record(Schema.String, Probability),
});

/** @hime5 oxlint-plugin-decision.answer.answer */
const AnswerSchema = Schema.Union([NoulAnswer, ChoiceAnswer]);

/** @hime5 oxlint-plugin-decision.answer.refusal-answer */
const RefusalAnswer = Schema.Struct({ type: Schema.Literal("refusal") });

export type Answer = typeof AnswerSchema.Type;

/** @hime5 oxlint-plugin-decision.answer.unchecked-answer */
interface UncheckedAnswer {
  readonly model: string;
  readonly value: unknown;
}

const decodeAnswer = Schema.decodeUnknownOption(AnswerSchema);

const isRefusal = Schema.is(RefusalAnswer);

export const probabilitiesOf = (answer: Answer): Readonly<Record<string, number>> => {
  if (answer.type === "noul") {
    return { yes: answer.noul };
  }
  return answer.probabilities;
};

const isAnswerTo = (ask: Ask, answer: Answer): boolean => {
  const question = questionAt(ask);
  if (question.type === "noul" || answer.type === "noul") {
    return question.type === answer.type;
  }
  const { choice } = answer;
  return Rec.has(question.criteria, choice) && Rec.has(probabilitiesOf(answer), choice);
};

export const answerTo = (
  ask: Ask,
  { model, value }: UncheckedAnswer,
): Result.Result<Answer, NoAnswerCause> => {
  if (isRefusal(value)) {
    return Result.fail({ kind: "refusal", model });
  }
  return decodeAnswer(value).pipe(
    Option.filter((answer) => isAnswerTo(ask, answer)),
    Result.fromOption((): NoAnswerCause => ({ kind: "invalid-answer", model })),
  );
};
