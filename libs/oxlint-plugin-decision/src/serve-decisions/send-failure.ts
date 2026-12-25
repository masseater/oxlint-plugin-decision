import { Array as Arr, Duration, Option, Result, String as Str, pipe } from "effect";
import { Headers } from "effect/http";
import type { HttpClientResponse } from "effect/http";

import { OUT_OF_BUDGET, nowMs } from "#/decision/index.ts";
import { errorMessageOf } from "#/read-answer.ts";

/** @hime5 oxlint-plugin-decision.send-failure.request-timeout */
const REQUEST_TIMEOUT = 408;

/** @hime5 oxlint-plugin-decision.send-failure.too-many-requests */
const TOO_MANY_REQUESTS = 429;

/** @hime5 oxlint-plugin-decision.send-failure.unauthorized */
const UNAUTHORIZED = 401;

/** @hime5 oxlint-plugin-decision.send-failure.first-server-error */
const FIRST_SERVER_ERROR = 500;

/** @hime5 oxlint-plugin-decision.send-failure.payload-too-large */
const PAYLOAD_TOO_LARGE = 413;

/** @hime5 oxlint-plugin-decision.send-failure.too-long-marks */
const TOO_LONG_MARKS: readonly string[] = [
  "max_tokens_exceeded",
  "context_length_exceeded",
  "string_too_long",
  "payload_too_large",
];

/** @hime5 oxlint-plugin-decision.send-failure.kind */
export type FailureKind = "network" | "transient" | "too-long" | "shut-out" | "late" | "final";

/**
 * @hime5 oxlint-plugin-decision.send-failure.send-failure
 * @internal
 */
export interface SendFailure {
  readonly kind: FailureKind;
  readonly reason: string;
  readonly retryAfterMs: Option.Option<number>;
}

/** @internal */
export const failedBecause = (reason: string): SendFailure => ({
  kind: "final",
  reason,
  retryAfterMs: Option.none(),
});

/** @internal */
export const tooLate = (failure: SendFailure): SendFailure => ({ ...failure, kind: "late" });

/** @internal */
export const networkFailure = ({ message }: Readonly<{ message: string }>): SendFailure => ({
  ...failedBecause(`network: ${message}`),
  kind: "network",
});

const retryAfterOf = ({
  headers,
}: Pick<HttpClientResponse.HttpClientResponse, "headers">): Option.Option<number> =>
  Headers.get(headers, "retry-after").pipe(
    Option.flatMap((value) => Result.getSuccess(Headers.parseRetryAfter(value))),
    Option.map((retryAfter) => Duration.toMillis(Headers.retryAfterDelay(retryAfter, nowMs()))),
  );

const isTransient = (status: number): boolean =>
  status === REQUEST_TIMEOUT || status === TOO_MANY_REQUESTS || status >= FIRST_SERVER_ERROR;

const kindOf = (status: number, reason: string, text: string): FailureKind => {
  if (status === UNAUTHORIZED || OUT_OF_BUDGET.test(reason)) {
    return "shut-out";
  }
  if (isTransient(status)) {
    return "transient";
  }
  const saysTooLong = pipe(
    TOO_LONG_MARKS,
    Arr.some((mark) => Str.includes(mark)(text)),
  );
  if (status === PAYLOAD_TOO_LARGE || saysTooLong) {
    return "too-long";
  }
  return "final";
};

/** @hime5 oxlint-plugin-decision.send-failure.failed-response */
interface FailedResponse {
  readonly response: Pick<HttpClientResponse.HttpClientResponse, "headers">;
  readonly status: number;
  readonly text: string;
  readonly body: unknown;
}

/** @internal */
export const httpFailure = ({ response, status, text, body }: FailedResponse): SendFailure => {
  const message = Option.getOrElse(errorMessageOf(body), () => "request failed");
  const reason = `http ${String(status)}: ${message}`;
  return { reason, kind: kindOf(status, reason, text), retryAfterMs: retryAfterOf(response) };
};
