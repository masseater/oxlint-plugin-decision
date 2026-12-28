import { Effect, Option, Schema, String as Str, pipe } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import type { HttpClientResponse } from "effect/http";

import type { SystemOneCall } from "./provider.ts";
import { errorMessageOf, failedBecause, httpFailure, networkFailure } from "./send-failure.ts";
import type { SendFailure } from "./send-failure.ts";
import type { WireRequest } from "./wire.ts";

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

/** @hime5 oxlint-plugin-decision.system-one.decision-response */
export interface DecisionResponse {
  readonly model: string;
  readonly answers: Readonly<Record<string, unknown>>;
}

const decodeEnvelope = Schema.decodeUnknownEffect(Envelope);

const decodeDecisions = Schema.decodeUnknownEffect(Decisions);

const decodeErrorStatus = Schema.decodeUnknownOption(ErrorStatus);

const decodeBody = Schema.decodeOption(Schema.fromJsonString(Schema.Unknown));

const responseIn = (
  body: unknown,
  reply: SystemOneCall["reply"],
  askedModel: string,
): Effect.Effect<DecisionResponse, Schema.SchemaError> => {
  if (reply === "enveloped") {
    return Effect.map(decodeEnvelope(body), ({ result: { answers } }) => ({
      model: askedModel,
      answers,
    }));
  }
  return Effect.map(decodeDecisions(body), ({ model, answers }) => ({
    model: pipe(
      Option.fromUndefinedOr(model),
      Option.filter(Str.isNonEmpty),
      Option.getOrElse(() => askedModel),
    ),
    answers,
  }));
};

const statusIn = (body: unknown, status: number): number =>
  Option.match(decodeErrorStatus(body), {
    onNone: () => status,
    onSome: ({ error }) => error.code,
  });

const readResponse = Effect.fn(function* readResponse(
  response: HttpClientResponse.HttpClientResponse,
  reply: SystemOneCall["reply"],
  askedModel: string,
) {
  const text = yield* Effect.mapError(response.text, networkFailure);
  const body = Option.getOrNull(decodeBody(text));
  if (response.status >= FIRST_REDIRECT || Option.isSome(errorMessageOf(body))) {
    const status = statusIn(body, response.status);
    return yield* Effect.fail(httpFailure({ response, status, text, body }));
  }
  return yield* Effect.mapError(responseIn(body, reply, askedModel), ({ message }) =>
    failedBecause({ kind: "invalid-response", message }),
  );
});

/** @internal */
export const sendSystemOne = (
  { url, model, token, headers, reply }: SystemOneCall,
  request: WireRequest,
  askedModel: string,
): Effect.Effect<DecisionResponse, SendFailure, HttpClient.HttpClient> =>
  HttpClientRequest.post(url).pipe(
    HttpClientRequest.bearerToken(token),
    HttpClientRequest.setHeaders(headers),
    HttpClientRequest.bodyJsonUnsafe({
      model,
      state: request.state,
      questions: request.questions,
    }),
    HttpClient.execute,
    Effect.mapError(networkFailure),
    Effect.flatMap((response) => readResponse(response, reply, askedModel)),
  );
