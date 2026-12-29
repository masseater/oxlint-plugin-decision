import { Match } from "effect";

/** @hime5 oxlint-plugin-decision.no-answer.told */
interface Told {
  readonly message: string;
}

/** @hime5 oxlint-plugin-decision.no-answer.http-failure */
interface HttpFailure extends Told {
  readonly status: number;
}

/** @hime5 oxlint-plugin-decision.no-answer.causes */
interface Causes {
  readonly blocked: HttpFailure;
  readonly busy: HttpFailure;
  readonly crash: Told;
  readonly "exceeds-window": unknown;
  readonly "invalid-answer": unknown;
  readonly "invalid-response": Told;
  readonly network: Told;
  readonly "out-of-budget": HttpFailure;
  readonly refusal: unknown;
  readonly rejected: HttpFailure;
  readonly timeout: unknown;
  readonly "too-long": HttpFailure;
  readonly unauthorized: HttpFailure;
  readonly unconfigured: Told;
  readonly "worker-failure": Told;
}

/** @hime5 oxlint-plugin-decision.no-answer.cause */
export type NoAnswerCause = {
  readonly [Kind in keyof Causes]: Causes[Kind] & { readonly kind: Kind };
}[keyof Causes];

/** @hime5 oxlint-plugin-decision.no-answer.no-answer */
export interface NoAnswer {
  readonly kind: "failed" | "late";
  readonly cause: NoAnswerCause;
}

const httpReason = ({ status, message }: HttpFailure): string =>
  `http ${String(status)}: ${message}`;

const messageOf = ({ message }: Told): string => message;

export const noAnswerReason = ({ cause }: NoAnswer): string =>
  Match.value(cause).pipe(
    Match.discriminatorsExhaustive("kind")({
      timeout: () => "timeout",
      crash: messageOf,
      unconfigured: messageOf,
      network: ({ message }) => `network: ${message}`,
      "invalid-response": ({ message }) => `invalid response: ${message}`,
      "worker-failure": ({ message }) => `the worker failed: ${message}`,
      blocked: httpReason,
      busy: httpReason,
      "out-of-budget": httpReason,
      rejected: httpReason,
      "too-long": httpReason,
      unauthorized: httpReason,
      "exceeds-window": () => "cannot read this much code at once",
      refusal: () => "refused to answer",
      "invalid-answer": () => "gave no valid answer",
    }),
  );

export const isTooLong = ({ cause }: NoAnswer): boolean =>
  cause.kind === "exceeds-window" || cause.kind === "too-long";

export const isDueToCode = (noAnswer: NoAnswer): boolean =>
  isTooLong(noAnswer) || noAnswer.cause.kind === "blocked";

export const isOutOfBudget = ({ cause }: NoAnswer): boolean => cause.kind === "out-of-budget";
