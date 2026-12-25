import { Effect, Option, Schema, String as Str, pipe } from "effect";
import type { Redacted } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import type { HttpClientResponse } from "effect/http";

import type { WireRequest } from "#/decision/index.ts";
import { errorMessageOf } from "#/read-answer.ts";

import { failedBecause, httpFailure, networkFailure } from "./send-failure.ts";
import type { SendFailure } from "./send-failure.ts";

/** @hime5 oxlint-plugin-decision.system-one.first-redirect */
const FIRST_REDIRECT = 300;

/** @hime5 oxlint-plugin-decision.system-one.decisions-schema */
const Decisions = Schema.Struct({
  model: Schema.optional(Schema.String),
  answers: Schema.Record(Schema.String, Schema.Unknown),
});

/** @hime5 oxlint-plugin-decision.system-one.envelope-schema */
const Envelope = Schema.Struct({ result: Decisions });

/** @hime5 oxlint-plugin-decision.system-one.error-status */
const ErrorStatus = Schema.Struct({ error: Schema.Struct({ code: Schema.Int }) });

/**
 * @hime5 oxlint-plugin-decision.system-one.decision-response
 * @internal
 */
export interface DecisionResponse {
  readonly model: string;
  readonly answers: Readonly<Record<string, unknown>>;
}

/**
 * @hime5 oxlint-plugin-decision.system-one.system-one-call
 * @internal
 */
export interface SystemOneCall {
  readonly url: string;
  readonly model: string;
  readonly token: Redacted.Redacted;
  readonly headers: Readonly<Record<string, string>>;
  readonly envelope: boolean;
}

const decodeEnvelope = Schema.decodeUnknownEffect(Envelope);

const decodeDecisions = Schema.decodeUnknownEffect(Decisions);

const decodeErrorStatus = Schema.decodeUnknownOption(ErrorStatus);

const decodeBody = Schema.decodeOption(Schema.fromJsonString(Schema.Unknown));

const decisionsIn = (
  body: unknown,
  envelope: boolean,
): Effect.Effect<typeof Decisions.Type, Schema.SchemaError> => {
  if (envelope) {
    return Effect.map(decodeEnvelope(body), ({ result }) => result);
  }
  return decodeDecisions(body);
};

const statusIn = (body: unknown, status: number): number =>
  Option.match(decodeErrorStatus(body), {
    onNone: () => status,
    onSome: ({ error }) => error.code,
  });

const readDecisions = Effect.fn(function* readDecisions(
  response: HttpClientResponse.HttpClientResponse,
  { model, envelope }: SystemOneCall,
) {
  const text = yield* Effect.mapError(response.text, networkFailure);
  const body = Option.getOrNull(decodeBody(text));
  if (response.status >= FIRST_REDIRECT || Option.isSome(errorMessageOf(body))) {
    const status = statusIn(body, response.status);
    return yield* Effect.fail(httpFailure({ response, status, text, body }));
  }
  const decisions = yield* Effect.mapError(decisionsIn(body, envelope), ({ message }) =>
    failedBecause(`invalid response: ${message}`),
  );
  const served = pipe(
    Option.fromUndefinedOr(decisions.model),
    Option.filter(Str.isNonEmpty),
    Option.getOrElse(() => model),
  );
  return { model: served, answers: decisions.answers } satisfies DecisionResponse;
});

/** @internal */
export const sendSystemOne = (
  call: SystemOneCall,
  wire: WireRequest,
): Effect.Effect<DecisionResponse, SendFailure, HttpClient.HttpClient> =>
  HttpClientRequest.post(call.url).pipe(
    HttpClientRequest.bearerToken(call.token),
    HttpClientRequest.setHeaders(call.headers),
    HttpClientRequest.bodyJsonUnsafe({
      model: call.model,
      state: wire.state,
      questions: wire.questions,
    }),
    HttpClient.execute,
    Effect.mapError(networkFailure),
    Effect.flatMap((response) => readDecisions(response, call)),
  );
