import { includesAny, reasonOf } from "@r_masseater/quinvaro";
import { Array as Arr, Duration, Match, Option, Predicate, Result, Schema, pipe } from "effect";
import { Headers } from "effect/http";
import type { HttpClientResponse } from "effect/http";

import type { NoAnswerCause } from "#/ask/index.ts";
import { nowMs } from "#/now-ms.ts";

/** @hime5 oxlint-plugin-decision.send-failure.status */
const STATUS = {
  unauthorized: 401,
  paymentRequired: 402,
  forbidden: 403,
  requestTimeout: 408,
  payloadTooLarge: 413,
  tooManyRequests: 429,
  firstServerError: 500,
} as const;

/** @hime5 oxlint-plugin-decision.send-failure.budget-words */
const BUDGET_WORDS = /^.*(?:credit|budget|spend limit|allocation)/iu;

/** @hime5 oxlint-plugin-decision.send-failure.key-limit-words */
const KEY_LIMIT_WORDS = /^.*key limit exceeded/iu;

/** @hime5 oxlint-plugin-decision.send-failure.message-separator */
const MESSAGE_SEPARATOR = "; ";

/** @hime5 oxlint-plugin-decision.send-failure.error-message */
const ErrorMessage = Schema.Struct({ message: Schema.String });

/** @hime5 oxlint-plugin-decision.send-failure.validation-message */
const ValidationMessage = Schema.Struct({ msg: Schema.String });

/** @hime5 oxlint-plugin-decision.send-failure.error-body */
const ErrorBody = Schema.Union([
  Schema.Struct({ errors: Schema.NonEmptyArray(ErrorMessage) }),
  Schema.Struct({ detail: Schema.NonEmptyArray(ValidationMessage) }),
  Schema.Struct({ detail: Schema.String }),
  Schema.Struct({ detail: ErrorMessage }),
  Schema.Struct({ error: ErrorMessage }),
]);

type HttpCause = Extract<NoAnswerCause, { readonly status: number }>;

/** @hime5 oxlint-plugin-decision.send-failure.send-failure */
export interface SendFailure {
  readonly cause: NoAnswerCause;
  readonly retryAfterMs: Option.Option<number>;
}

/** @hime5 oxlint-plugin-decision.send-failure.coded */
const Coded = Schema.Struct({ code: Schema.String });

const decodeCoded = Schema.decodeUnknownOption(Coded);

const decodeErrorBody = Schema.decodeUnknownOption(ErrorBody);

const saysTooLong = includesAny([
  "max_tokens_exceeded",
  "context_length_exceeded",
  "string_too_long",
  "payload_too_large",
]);

const messagesOf = (body: typeof ErrorBody.Type): readonly string[] =>
  Match.value(body).pipe(
    Match.when({ errors: Match.defined }, ({ errors }) =>
      pipe(
        errors,
        Arr.map(({ message }) => message),
      ),
    ),
    Match.when({ error: Match.defined }, ({ error }) => [error.message]),
    Match.when({ detail: Match.string }, ({ detail }) => [detail]),
    Match.when({ detail: { message: Match.string } }, ({ detail }) => [detail.message]),
    Match.when({ detail: Match.defined }, ({ detail }) =>
      pipe(
        detail,
        Arr.map(({ msg }) => msg),
      ),
    ),
    Match.exhaustive,
  );

export const errorMessageOf = (body: unknown): Option.Option<string> =>
  decodeErrorBody(body).pipe(Option.map(messagesOf), Option.map(Arr.join(MESSAGE_SEPARATOR)));

export const failedBecause = (cause: NoAnswerCause): SendFailure => ({
  cause,
  retryAfterMs: Option.none(),
});

const rootOf = (error: unknown): unknown => {
  if (Predicate.hasProperty(error, "cause") && Predicate.isNotNullish(error.cause)) {
    return rootOf(error.cause);
  }
  return error;
};

const rootReasonOf = (root: unknown): string =>
  Option.match(decodeCoded(root), {
    onNone: () => reasonOf(root),
    onSome: ({ code }) => code,
  });

export const networkFailure = (error: Readonly<Error>): SendFailure =>
  failedBecause({
    kind: "network",
    message: `${error.message}: ${pipe(error, rootOf, rootReasonOf)}`,
  });

const retryAfterOf = ({
  headers,
}: Pick<HttpClientResponse.HttpClientResponse, "headers">): Option.Option<number> =>
  Headers.get(headers, "retry-after").pipe(
    Option.flatMap((value) => Result.getSuccess(Headers.parseRetryAfter(value))),
    Option.map((retryAfter) => Duration.toMillis(Headers.retryAfterDelay(retryAfter, nowMs()))),
  );

const isBusy = (status: number): boolean =>
  status === STATUS.requestTimeout ||
  status === STATUS.tooManyRequests ||
  status >= STATUS.firstServerError;

/** @hime5 oxlint-plugin-decision.send-failure.failed-response */
interface FailedResponse {
  readonly response: Pick<HttpClientResponse.HttpClientResponse, "headers">;
  readonly status: number;
  readonly text: string;
  readonly body: unknown;
}

const isBudgetSpent = (status: number, message: string): boolean =>
  status === STATUS.paymentRequired ||
  (status === STATUS.forbidden && KEY_LIMIT_WORDS.test(message)) ||
  ((status === STATUS.forbidden || status === STATUS.tooManyRequests) &&
    BUDGET_WORDS.test(message));

const kindOf = (status: number, message: string, text: string): HttpCause["kind"] => {
  if (status === STATUS.unauthorized) {
    return "unauthorized";
  }
  if (isBudgetSpent(status, message)) {
    return "out-of-budget";
  }
  if (isBusy(status)) {
    return "busy";
  }
  if (status === STATUS.payloadTooLarge || saysTooLong(text)) {
    return "too-long";
  }
  return "rejected";
};

export const httpFailure = ({ response, status, text, body }: FailedResponse): SendFailure => {
  const message = Option.getOrElse(errorMessageOf(body), () => "request failed");
  return {
    cause: { kind: kindOf(status, message, text), status, message },
    retryAfterMs: retryAfterOf(response),
  };
};
