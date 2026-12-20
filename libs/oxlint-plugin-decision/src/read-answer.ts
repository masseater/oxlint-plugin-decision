import { Array as Arr, Option, Schema, String as Str, pipe } from "effect";

/** @hime5 oxlint-plugin-decision.read-answer.model-separator */
const MODEL_SEPARATOR = "/";

/** @hime5 oxlint-plugin-decision.read-answer.request-failed */
const REQUEST_FAILED = "request failed";

/** @hime5 oxlint-plugin-decision.read-answer.message-separator */
const MESSAGE_SEPARATOR = "; ";

/** @hime5 oxlint-plugin-decision.read-answer.probability */
export const Probability = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }));

/** @hime5 oxlint-plugin-decision.read-answer.noul-answer */
export const NoulAnswer = Schema.Struct({ type: Schema.Literal("noul"), noul: Probability });

/** @hime5 oxlint-plugin-decision.read-answer.choice-answer */
export const ChoiceAnswer = Schema.Struct({
  type: Schema.Literal("choice"),
  choice: Schema.String,
  probabilities: Schema.optional(Schema.Record(Schema.String, Probability)),
});

/** @hime5 oxlint-plugin-decision.read-answer.answer */
export const Answer = Schema.Union([NoulAnswer, ChoiceAnswer]);

/** @hime5 oxlint-plugin-decision.read-answer.refusal-answer */
const RefusalAnswer = Schema.Struct({ type: Schema.Literal("refusal") });

/** @hime5 oxlint-plugin-decision.read-answer.wire-answer */
export const WireAnswer = Schema.Union([NoulAnswer, ChoiceAnswer, RefusalAnswer]);

/** @hime5 oxlint-plugin-decision.read-answer.error-message */
const ErrorMessage = Schema.Struct({ message: Schema.String });

/** @hime5 oxlint-plugin-decision.read-answer.error-body */
const ErrorBody = Schema.Union([
  Schema.Struct({ errors: Schema.NonEmptyArray(ErrorMessage) }),
  Schema.Struct({ detail: ErrorMessage }),
  Schema.Struct({ error: ErrorMessage }),
]);

export type AnswerValue = typeof Answer.Type;

export const isAnswered = (answer: typeof WireAnswer.Type): answer is AnswerValue =>
  answer.type !== "refusal";

const decodeNoul = Schema.decodeUnknownOption(NoulAnswer);

const decodeChoice = Schema.decodeUnknownOption(ChoiceAnswer);

const decodeErrorBody = Schema.decodeUnknownOption(ErrorBody);

export const noulOf = (answer: unknown): Option.Option<typeof NoulAnswer.Type> =>
  decodeNoul(answer);

export const choiceOf = (answer: unknown): Option.Option<typeof ChoiceAnswer.Type> =>
  decodeChoice(answer);

export const probabilityOfChoice = ({
  choice,
  probabilities,
}: Readonly<{
  choice: string;
  probabilities?: Readonly<Record<string, number>> | undefined;
}>): Option.Option<number> =>
  Option.fromUndefinedOr(probabilities).pipe(
    Option.flatMap((byLabel) => Option.fromUndefinedOr(byLabel[choice])),
  );

export const probabilitiesOf = (
  answer: AnswerValue,
): Option.Option<Readonly<Record<string, number>>> => {
  if (answer.type === "noul") {
    return Option.some({ yes: answer.noul });
  }
  return Option.fromUndefinedOr(answer.probabilities);
};

export const errorMessageOf = (body: unknown): string =>
  Option.match(decodeErrorBody(body), {
    onNone: () => REQUEST_FAILED,
    onSome: (decoded) => {
      if ("detail" in decoded) {
        return decoded.detail.message;
      }
      if ("error" in decoded) {
        return decoded.error.message;
      }
      return pipe(
        decoded.errors,
        Arr.map(({ message }) => message),
        Arr.join(MESSAGE_SEPARATOR),
      );
    },
  });

export const modelNameOf = (model: string): string =>
  pipe(
    Str.split(model, MODEL_SEPARATOR),
    Arr.last,
    Option.filter(Str.isNonEmpty),
    Option.getOrElse(() => model),
  );
