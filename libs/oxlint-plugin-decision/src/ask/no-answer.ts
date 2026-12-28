import { Match } from "effect";

/** @hime5 oxlint-plugin-decision.no-answer.told */
interface Told {
  readonly message: string;
}

/** @hime5 oxlint-plugin-decision.no-answer.refused-request */
interface RefusedRequest extends Told {
  readonly status: number;
}

/** @hime5 oxlint-plugin-decision.no-answer.unusable-answer */
interface UnusableAnswer {
  readonly model: string;
}

/** @hime5 oxlint-plugin-decision.no-answer.unsent-request */
interface UnsentRequest {
  readonly model: string;
}

/** @hime5 oxlint-plugin-decision.no-answer.causes */
interface Causes {
  readonly busy: RefusedRequest;
  readonly crash: Told;
  readonly "exceeds-window": UnsentRequest;
  readonly "invalid-answer": UnusableAnswer;
  readonly "invalid-response": Told;
  readonly network: Told;
  readonly "out-of-budget": RefusedRequest;
  readonly refusal: UnusableAnswer;
  readonly rejected: RefusedRequest;
  readonly timeout: unknown;
  readonly "too-long": RefusedRequest;
  readonly unauthorized: RefusedRequest;
  readonly unconfigured: Told;
  readonly "worker-failure": Told;
}

/** @hime5 oxlint-plugin-decision.no-answer.cause */
export type NoAnswerCause = {
  readonly [Kind in keyof Causes]: Causes[Kind] & { readonly kind: Kind };
}[keyof Causes];

/** @hime5 oxlint-plugin-decision.no-answer.no-answer */
export interface NoAnswer {
  readonly kind: "failed" | "late" | "resting";
  readonly cause: NoAnswerCause;
}

const httpReason = ({ status, message }: RefusedRequest): string =>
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
      busy: httpReason,
      "out-of-budget": httpReason,
      rejected: httpReason,
      "too-long": httpReason,
      unauthorized: httpReason,
      "exceeds-window": ({ model }) => `${model} cannot read this much code at once`,
      refusal: ({ model }) => `${model} refused to answer`,
      "invalid-answer": ({ model }) => `${model} gave no valid answer`,
    }),
  );

export const isTooLong = ({ cause }: NoAnswer): boolean =>
  cause.kind === "exceeds-window" || cause.kind === "too-long";

export const isOutOfBudget = ({ cause }: NoAnswer): boolean => cause.kind === "out-of-budget";
