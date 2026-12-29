import { Effect, Option, Schema, String as Str, pipe } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import type { HttpClientResponse } from "effect/http";

import type { DecisionCall } from "./provider.ts";
import { errorMessageOf, failedBecause, httpFailure, networkFailure } from "./send-failure.ts";
import type { SendFailure } from "./send-failure.ts";
import type { WireRequest } from "./wire.ts";

/** @hime5 oxlint-plugin-decision.decision-call.first-redirect */
const FIRST_REDIRECT = 300;

/** @hime5 oxlint-plugin-decision.decision-call.fetch-options */
const FETCH_OPTIONS = { redirect: "manual" } as const;

/** @hime5 oxlint-plugin-decision.decision-call.decisions */
const Decisions = Schema.Struct({
  model: Schema.optional(Schema.String),
  answers: Schema.Record(Schema.String, Schema.Unknown),
});

/** @hime5 oxlint-plugin-decision.decision-call.envelope */
const Envelope = Schema.Struct({ result: Decisions });

/** @hime5 oxlint-plugin-decision.decision-call.reading */
const Reading = Schema.Struct({
  result: Schema.Struct({ usage: Schema.Struct({ input_tokens: Schema.Finite }) }),
});

/** @hime5 oxlint-plugin-decision.decision-call.error-status */
const ErrorStatus = Schema.Struct({ error: Schema.Struct({ code: Schema.Int }) });

/** @hime5 oxlint-plugin-decision.decision-call.decision-response */
export interface DecisionResponse {
  readonly model: string;
  readonly answers: Readonly<Record<string, unknown>>;
}

const decodeEnvelope = Schema.decodeUnknownEffect(Envelope);

const decodeDecisions = Schema.decodeUnknownEffect(Decisions);

const decodeReading = Schema.decodeUnknownOption(Reading);

const decodeErrorStatus = Schema.decodeUnknownOption(ErrorStatus);

const decodeBody = Schema.decodeOption(Schema.fromJsonString(Schema.Unknown));

const isCut = (body: unknown, windowTokens: number): boolean =>
  Option.exists(decodeReading(body), ({ result }) => result.usage.input_tokens >= windowTokens);

const responseIn = (
  body: unknown,
  reply: DecisionCall["reply"],
  askedModel: string,
): Effect.Effect<DecisionResponse, Schema.SchemaError | SendFailure> => {
  if (reply.kind === "enveloped") {
    if (isCut(body, reply.windowTokens)) {
      return Effect.fail(failedBecause({ kind: "exceeds-window" }));
    }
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
  reply: DecisionCall["reply"],
  askedModel: string,
) {
  const text = yield* Effect.mapError(response.text, networkFailure);
  const body = Option.getOrNull(decodeBody(text));
  if (response.status >= FIRST_REDIRECT || Option.isSome(errorMessageOf(body))) {
    const status = statusIn(body, response.status);
    return yield* Effect.fail(httpFailure({ response, status, text, body }));
  }
  return yield* responseIn(body, reply, askedModel).pipe(
    Effect.catchIf(Schema.isSchemaError, ({ message }) =>
      Effect.fail(failedBecause({ kind: "invalid-response", message })),
    ),
  );
});

/** @internal */
export const sendDecisionCall = (
  { url, model, token, headers, reply }: DecisionCall,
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
    Effect.provideService(FetchHttpClient.RequestInit, FETCH_OPTIONS),
    Effect.mapError(networkFailure),
    Effect.flatMap((response) => readResponse(response, reply, askedModel)),
  );
