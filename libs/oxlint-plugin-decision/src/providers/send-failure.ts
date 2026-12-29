import { includesAny, reasonOf } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Boolean as Bool,
  Duration,
  Match,
  Number as Num,
  Option,
  Predicate,
  Result,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { Headers, Url } from "effect/http";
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
  firstClientError: 400,
  firstServerError: 500,
} as const;

/** @hime5 oxlint-plugin-decision.send-failure.budget-words */
const BUDGET_WORDS = /^.*(?:credit|budget|spend(?:ing)? limit|allocation|insufficient balance)/iu;

/** @hime5 oxlint-plugin-decision.send-failure.key-limit-words */
const KEY_LIMIT_WORDS = /^.*key limit exceeded/iu;

/** @hime5 oxlint-plugin-decision.send-failure.no-wait */
const NO_WAIT = 0;

/** @hime5 oxlint-plugin-decision.send-failure.message-separator */
const MESSAGE_SEPARATOR = "; ";

/** @hime5 oxlint-plugin-decision.send-failure.error-message */
const ErrorMessage = Schema.Struct({ message: Schema.String });

/** @hime5 oxlint-plugin-decision.send-failure.error-messages */
const ErrorMessages = Schema.NonEmptyArray(ErrorMessage);

/** @hime5 oxlint-plugin-decision.send-failure.validation-message */
const ValidationMessage = Schema.Struct({ msg: Schema.String });

/** @hime5 oxlint-plugin-decision.send-failure.error-body */
const ErrorBody = Schema.Union([
  Schema.Struct({ errors: ErrorMessages }),
  Schema.Struct({ detail: Schema.NonEmptyArray(ValidationMessage) }),
  Schema.Struct({ detail: Schema.String }),
  Schema.Struct({ detail: ErrorMessage }),
  Schema.Struct({ error: Schema.Union([ErrorMessage, ErrorMessages]) }),
]);

/** @hime5 oxlint-plugin-decision.send-failure.passed-on */
const PassedOn = Schema.Struct({
  raw: Schema.Union([Schema.fromJsonString(Schema.Unknown), Schema.Unknown]),
  provider_name: Schema.optionalKey(Schema.String),
});

/** @hime5 oxlint-plugin-decision.send-failure.passed-on-body */
const PassedOnBody = Schema.Struct({ error: Schema.Struct({ metadata: PassedOn }) });

/** @hime5 oxlint-plugin-decision.send-failure.passed-on-chars */
const PASSED_ON_CHARS = 200;

/** @hime5 oxlint-plugin-decision.send-failure.unsettled-spending */
const UnsettledSpending = Schema.Struct({
  limit_source: Schema.Literal("openrouter_in_flight_budget"),
});

/** @hime5 oxlint-plugin-decision.send-failure.unsettled-body */
const UnsettledBody = Schema.Struct({ error: Schema.Struct({ metadata: UnsettledSpending }) });

/** @hime5 oxlint-plugin-decision.send-failure.flagged-input */
const FlaggedInput = Schema.Struct({ flagged_input: Schema.String });

/** @hime5 oxlint-plugin-decision.send-failure.flagged-body */
const FlaggedBody = Schema.Struct({ error: Schema.Struct({ metadata: FlaggedInput }) });

/** @hime5 oxlint-plugin-decision.send-failure.no-reply-from-model */
const NO_REPLY_FROM_MODEL = 2005;

/** @hime5 oxlint-plugin-decision.send-failure.unanswered-errors */
const UnansweredErrors = Schema.NonEmptyArray(
  Schema.Struct({ code: Schema.Literal(NO_REPLY_FROM_MODEL) }),
);

/** @hime5 oxlint-plugin-decision.send-failure.unanswered-body */
const UnansweredBody = Schema.Union([
  Schema.Struct({ errors: UnansweredErrors }),
  Schema.Struct({ error: UnansweredErrors }),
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

const waitsForSpendingToSettle = Schema.is(UnsettledBody);

const flagsTheInput = Schema.is(FlaggedBody);

const gotNoReplyFromTheModel = Schema.is(UnansweredBody);

const decodeErrorBody = Schema.decodeUnknownOption(ErrorBody);

const decodeText = Schema.decodeUnknownOption(Schema.String);

const decodePassedOn = Schema.decodeUnknownOption(PassedOnBody);

const saysBlocked = Str.startsWith("Request blocked");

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
    Match.when({ error: Match.defined }, ({ error }) =>
      pipe(
        Arr.ensure(error),
        Arr.map(({ message }) => message),
      ),
    ),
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

const firstLineOf = (raw: unknown): Option.Option<string> =>
  decodeText(raw).pipe(
    Option.map((text) => pipe(Str.trim(text), Str.split("\n"), Arr.headNonEmpty)),
    Option.map(Str.takeLeft(PASSED_ON_CHARS)),
    Option.filter(Str.isNonEmpty),
  );

const passedOnReasonOf = (body: unknown): Option.Option<string> =>
  decodePassedOn(body).pipe(
    Option.flatMap(({ error: { metadata } }) => {
      const { raw, provider_name: provider = "" } = metadata;
      return errorMessageOf(raw).pipe(
        Option.orElse(() => firstLineOf(raw)),
        Option.map((reason) =>
          pipe([provider, reason], Arr.filter(Str.isNonEmpty), Arr.join(": ")),
        ),
      );
    }),
  );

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

const isVagueCode = Str.startsWith("UND_ERR_");

const rootReasonOf = (root: unknown): string =>
  Option.match(decodeCoded(root), {
    onNone: () => reasonOf(root),
    onSome: ({ code }) => {
      if (isVagueCode(code)) {
        return `${code}: ${reasonOf(root)}`;
      }
      return code;
    },
  });

export const networkFailure = (error: Readonly<Error>): SendFailure =>
  failedBecause({
    kind: "network",
    message: `${error.message}: ${pipe(error, rootOf, rootReasonOf)}`,
  });

type HasHeaders = Pick<HttpClientResponse.HttpClientResponse, "headers">;

const msUntilReset = ({ headers }: HasHeaders): Option.Option<number> =>
  Headers.get(headers, "x-ratelimit-reset").pipe(
    Option.flatMap(Num.parse),
    Option.map((resetAt) => resetAt - nowMs()),
    Option.filter(Num.isGreaterThan(NO_WAIT)),
  );

const retryAfterOf = (response: HasHeaders): Option.Option<number> =>
  Headers.get(response.headers, "retry-after").pipe(
    Option.flatMap((value) => Result.getSuccess(Headers.parseRetryAfter(value))),
    Option.map((retryAfter) => Duration.toMillis(Headers.retryAfterDelay(retryAfter, nowMs()))),
    Option.orElse(() => msUntilReset(response)),
  );

/** @hime5 oxlint-plugin-decision.send-failure.failed-response */
interface FailedResponse {
  readonly response: Pick<HttpClientResponse.HttpClientResponse, "headers" | "request" | "status">;
  readonly status: number;
  readonly text: string;
  readonly body: unknown;
}

type Refused = Omit<FailedResponse, "response">;

const isBusy = ({ status, body }: Refused): boolean =>
  waitsForSpendingToSettle(body) ||
  gotNoReplyFromTheModel(body) ||
  status === STATUS.requestTimeout ||
  status === STATUS.tooManyRequests ||
  status >= STATUS.firstServerError;

const isBudgetSpent = ({ status, body }: Refused, message: string): boolean =>
  (status === STATUS.paymentRequired && !waitsForSpendingToSettle(body)) ||
  (status === STATUS.forbidden && KEY_LIMIT_WORDS.test(message)) ||
  ((status === STATUS.forbidden || status === STATUS.tooManyRequests) &&
    BUDGET_WORDS.test(message));

const isBlocked = ({ status, body }: Refused, message: string): boolean =>
  status === STATUS.forbidden && (saysBlocked(message) || flagsTheInput(body));

const isTooLong = ({ status, text }: Refused): boolean =>
  status === STATUS.payloadTooLarge || saysTooLong(text);

const kindOf = (refused: Refused, message: string): HttpCause["kind"] => {
  if (refused.status === STATUS.unauthorized) {
    return "unauthorized";
  }
  if (isBlocked(refused, message)) {
    return "blocked";
  }
  if (isBudgetSpent(refused, message)) {
    return "out-of-budget";
  }
  if (isBusy(refused)) {
    return "busy";
  }
  return Bool.match(isTooLong(refused), {
    onTrue: () => "too-long",
    onFalse: () => "rejected",
  });
};

const redirectOf = ({
  headers,
  request,
  status,
}: FailedResponse["response"]): Option.Option<string> =>
  Headers.get(headers, "location").pipe(
    Option.filter(() => status < STATUS.firstClientError),
    Option.flatMap((location) => Result.getSuccess(Url.fromString(location, request.url))),
    Option.map(
      ({ origin, pathname }) =>
        `redirects to ${origin}${pathname}, which is not followed; check the base URL of the provider`,
    ),
  );

export const httpFailure = ({ response, ...refused }: FailedResponse): SendFailure => {
  const message = redirectOf(response).pipe(
    Option.orElse(() => errorMessageOf(refused.body)),
    Option.getOrElse(() => "request failed"),
  );
  const quoted = Option.match(passedOnReasonOf(refused.body), {
    onNone: () => message,
    onSome: (reason) => `${message} (${reason})`,
  });
  return {
    cause: { kind: kindOf(refused, message), status: refused.status, message: quoted },
    retryAfterMs: retryAfterOf(response),
  };
};
