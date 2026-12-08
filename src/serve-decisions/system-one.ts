import { Array as Arr, Effect, Option, Schedule, Schema, pipe } from "effect";
import type { Redacted } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

import { AnswerSchema, OUT_OF_BUDGET } from "#/decision/index.ts";
import type { DecisionResponse, WireRequest } from "#/decision/index.ts";

/**
 * Lowest HTTP status that no longer counts as success.
 * @hime5 oxlint-plugin-decision.system-one.first-redirect
 */
const FIRST_REDIRECT = 300;

/**
 * Failures worth retrying: timeouts, rate limits and server errors.
 * @hime5 oxlint-plugin-decision.system-one.transient
 */
const TRANSIENT = /^http (?:408|429|5\d\d):/u;

/**
 * Delay before the first retry of a transient failure.
 * @hime5 oxlint-plugin-decision.system-one.retry-initial-ms
 */
const RETRY_INITIAL_MS = 10;

/**
 * Factor each retry delay grows by.
 * @hime5 oxlint-plugin-decision.system-one.retry-exponent
 */
const RETRY_EXPONENT = 2;

/** Answer body of the model server: the model that decided and its answers keyed by question. */
const Decisions = Schema.Struct({
  model: Schema.String,
  answers: Schema.Record(Schema.String, AnswerSchema),
});

/** Wrapper the Cloudflare API puts around the answers under result. */
const Envelope = Schema.Struct({ result: Decisions });

/** One error message in a failed response. */
const ErrorMessage = Schema.Struct({ message: Schema.String });

/** Shapes of a failed response body, either a list of errors or a single detail. */
const ErrorBody = Schema.Union([
  Schema.Struct({ errors: Schema.NonEmptyArray(ErrorMessage) }),
  Schema.Struct({ detail: ErrorMessage }),
]);

/** Reads a failed response body, if it has a known shape. */
const decodeErrorBody = Schema.decodeUnknownOption(ErrorBody);

/** Turns a failed response body into readable text, joining several errors. */
const messageOfBody = (body: unknown): string =>
  Option.match(decodeErrorBody(body), {
    onNone: () => "request failed",
    onSome: (decoded) => {
      if ("detail" in decoded) {
        return decoded.detail.message;
      }
      return pipe(
        decoded.errors,
        Arr.map(({ message }) => message),
        Arr.join("; "),
      );
    },
  });

/** Fails with the HTTP status and the server's message of a response that did not succeed. */
const failureOf = (response: HttpClientResponse.HttpClientResponse): Effect.Effect<never, string> =>
  response.json.pipe(
    Effect.option,
    Effect.flatMap((body) =>
      Effect.fail(
        `http ${String(response.status)}: ${body.pipe(Option.getOrUndefined, messageOfBody)}`,
      ),
    ),
  );

/**
 * Where and how to send decision questions: endpoint, model, token, extra headers and whether
 * answers come wrapped.
 * @internal
 */
export interface SystemOneCall {
  readonly url: string;
  readonly model: string;
  readonly token: Redacted.Redacted;
  readonly headers: Readonly<Record<string, string>>;
  readonly envelope: boolean;
}

/** Reads answers wrapped in a Cloudflare API envelope. */
const decodeEnvelope = HttpClientResponse.schemaBodyJson(Envelope);

/** Reads answers returned without an envelope. */
const decodeDecisions = HttpClientResponse.schemaBodyJson(Decisions);

/** Describes a response whose body did not match the expected answers. */
const invalid = ({ message }: Readonly<{ message: string }>): string =>
  `invalid response: ${message}`;

/** Reads the answers from a response, unwrapping the envelope when the endpoint uses one. */
const decisionsOf = (
  response: HttpClientResponse.HttpClientResponse,
  envelope: boolean,
): Effect.Effect<typeof Decisions.Type, string> => {
  if (envelope) {
    return decodeEnvelope(response).pipe(
      Effect.mapBoth({ onSuccess: ({ result }) => result, onFailure: invalid }),
    );
  }
  return decodeDecisions(response).pipe(Effect.mapError(invalid));
};

/** Tells whether a failure should be retried, leaving out running out of budget. */
const isTransient = (error: string): boolean => TRANSIENT.test(error) && !OUT_OF_BUDGET.test(error);

/**
 * Posts the decision questions to a model server, retrying transient failures, and returns the
 * model's answers.
 * @internal
 */
export const sendSystemOne = Effect.fn("sendSystemOne")(function* sendSystemOne(
  call: SystemOneCall,
  wire: WireRequest,
) {
  const client = yield* HttpClient.HttpClient;
  const response = yield* HttpClientRequest.post(call.url).pipe(
    HttpClientRequest.bearerToken(call.token),
    HttpClientRequest.setHeaders(call.headers),
    HttpClientRequest.bodyJsonUnsafe({
      model: call.model,
      state: wire.state,
      questions: wire.questions,
    }),
    client.execute,
    Effect.mapError(({ message }) => `network: ${message}`),
    Effect.filterOrElse((sent) => sent.status < FIRST_REDIRECT, failureOf),
    Effect.retry({
      schedule: Schedule.exponential(RETRY_INITIAL_MS, RETRY_EXPONENT),
      while: isTransient,
    }),
  );
  const decisions = yield* decisionsOf(response, call.envelope);
  return { model: decisions.model, answers: decisions.answers } satisfies DecisionResponse;
});
