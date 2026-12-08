import { Array as Arr, Effect, MutableRef, Option, pipe } from "effect";
import type { Config } from "effect";
import type { HttpClient } from "effect/http";
import { runAsWorker } from "synckit";

import { OUT_OF_BUDGET, mergeResponses, messageOf } from "#/decision/index.ts";
import type {
  DecideInput,
  DecideResult,
  DecisionRequest,
  DecisionResponse,
  WireRequest,
} from "#/decision/index.ts";

import type { AppServices } from "./app-context.ts";
import { cachedAnswers, isComplete, missingRequest, readCache, writeCache } from "./cache.ts";
import type { CacheServices, QuestionCache } from "./cache.ts";
import { workerServices } from "./services.ts";

/**
 * Everything a worker needs to read the cache and call the decision endpoint.
 * @internal
 */
export type Services = AppServices | CacheServices | HttpClient.HttpClient;

/** Batch of decision requests one worker call receives. */
type Inputs = Arr.NonEmptyReadonlyArray<DecideInput>;

/**
 * How decision requests reach the model server: its endpoint, how a request splits into wire calls,
 * and how each is sent.
 * @internal
 */
export interface Transport {
  readonly endpoint: Config.Config<string>;
  readonly wires: (request: DecisionRequest) => Arr.NonEmptyReadonlyArray<WireRequest>;
  readonly send: (
    endpoint: string,
    wire: WireRequest,
  ) => Effect.Effect<DecisionResponse, Config.ConfigError | string, Services>;
}

/**
 * Reason the budget ran out, kept so later requests in the process fail at once instead of calling
 * again.
 * @hime5 oxlint-plugin-decision.serve-decisions.spent-budget
 */
const spent = MutableRef.make(Option.none<string>());

/** Records an out-of-budget failure so no further requests are sent. */
const remember = (error: unknown): Effect.Effect<void> =>
  Effect.sync(() => {
    if (typeof error === "string" && OUT_OF_BUDGET.test(error)) {
      MutableRef.set(spent, Option.some(error));
    }
  });

/** Sends every wire call of a request within its timeout and merges the answers. */
const ask = Effect.fn("ask")(function* ask(
  transport: Transport,
  endpoint: string,
  { request, timeoutMs }: DecideInput,
) {
  const responses = yield* Effect.forEach(
    transport.wires(request),
    (wire) => transport.send(endpoint, wire),
    { concurrency: "unbounded" },
  ).pipe(
    Effect.timeoutOrElse({
      duration: timeoutMs,
      orElse: () => Effect.fail("timeout"),
    }),
  );
  return mergeResponses(responses);
});

/** Asks the model unless the budget already ran out. */
const askUnlessSpent = (
  transport: Transport,
  endpoint: string,
  input: DecideInput,
): ReturnType<typeof ask> =>
  spent.pipe(
    MutableRef.get,
    Option.match({
      onSome: (reason) => Effect.fail(reason),
      onNone: () => ask(transport, endpoint, input).pipe(Effect.tapError(remember)),
    }),
  );

/** Writes each new answer to the cache entry of its question. */
const store = Effect.fn("store")(function* store(
  entries: readonly QuestionCache[],
  response: DecisionResponse,
) {
  yield* Effect.forEach(
    entries,
    ({ id, file }: QuestionCache) =>
      Option.match(Option.fromUndefinedOr(response.answers[id]), {
        onNone: () => Effect.void,
        onSome: (answer) => writeCache(file, { model: response.model, answer }).pipe(Effect.ignore),
      }),
    { concurrency: "unbounded", discard: true },
  );
});

/** Model that answered the cached questions, if any were cached. */
const servedModel = (entries: readonly QuestionCache[]): Option.Option<string> =>
  pipe(
    entries,
    Arr.findFirst(({ cached }) => cached),
    Option.map(({ model }) => model),
  );

/** Question ids of cache entries. */
const idsOf = (entries: readonly QuestionCache[]): readonly string[] =>
  pipe(
    entries,
    Arr.map(({ id }) => id),
  );

/** Asks only the uncached questions and caches them once the response is complete. */
const askMissing = Effect.fn("askMissing")(function* askMissing(
  transport: Transport,
  { endpoint, entries }: Readonly<{ endpoint: string; entries: readonly QuestionCache[] }>,
  input: DecideInput,
) {
  const missing = pipe(
    entries,
    Arr.filter(({ cached }) => Option.isNone(cached)),
  );
  yield* Effect.annotateCurrentSpan({ askedQuestions: missing.length });
  const request = pipe(input.request, missingRequest(idsOf(missing)));
  const asked = yield* askUnlessSpent(transport, endpoint, { ...input, request });
  const response = { model: asked.model, answers: { ...cachedAnswers(entries), ...asked.answers } };
  if (isComplete(response, input.request)) {
    yield* store(missing, asked);
  }
  return response;
});

/** Answers a request from the cache when every question is cached, otherwise asks the model. */
const decide = Effect.fn("decide")(function* decide(transport: Transport, input: DecideInput) {
  yield* Effect.annotateCurrentSpan({ model: input.request.model });
  const endpoint = yield* transport.endpoint;
  const entries = yield* readCache(endpoint, input.request);
  const hit = pipe(
    entries,
    Arr.every(({ cached }) => Option.isSome(cached)),
  );
  yield* Effect.annotateCurrentSpan({ cached: hit });
  if (hit) {
    const model = Option.getOrElse(servedModel(entries), () => input.request.model);
    return { response: { model, answers: cachedAnswers(entries) }, cached: true };
  }
  return { response: yield* askMissing(transport, { endpoint, entries }, input), cached: false };
});

/** Readable failure reason of an error. */
const reasonOf = (error: unknown): string => {
  if (typeof error === "string") {
    return error;
  }
  return messageOf(error);
};

/** Answers one request, turning failure into a result instead of an error. */
const decideOne = (
  transport: Transport,
  input: DecideInput,
): Effect.Effect<DecideResult, never, Services> =>
  decide(transport, input).pipe(
    Effect.match({
      onSuccess: ({ response, cached }): DecideResult => ({ ok: true, response, cached }),
      onFailure: (error): DecideResult => ({ ok: false, reason: reasonOf(error) }),
    }),
  );

/** Answers all requests of a batch concurrently. */
const decideEach = (
  transport: Transport,
  inputs: Inputs,
): Effect.Effect<Arr.NonEmptyReadonlyArray<DecideResult>> =>
  Effect.all(
    pipe(
      inputs,
      Arr.map((input) => decideOne(transport, input)),
    ),
    { concurrency: "unbounded" },
  ).pipe(Effect.provide(workerServices));

/**
 * Runs the synchronous lint worker that answers decision requests over the given transport.
 * @internal
 */
export const serveDecisions = (transport: Transport): void => {
  runAsWorker((inputs: Inputs): Promise<Arr.NonEmptyReadonlyArray<DecideResult>> =>
    Effect.runPromise(decideEach(transport, inputs)),
  );
};
