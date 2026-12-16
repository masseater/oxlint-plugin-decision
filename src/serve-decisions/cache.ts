import { sqliteStore } from "@r_masseater/node-repo/sqlite-store";
import type { SqliteStore } from "@r_masseater/node-repo/sqlite-store";
import {
  Array as Arr,
  Effect,
  Function as Fn,
  Layer,
  Option,
  Record as Rec,
  Schema,
  pipe,
} from "effect";
import { Digest } from "effect/crypto";
import { KeyValueStore } from "effect/persistence";

import { PREFIX, parseVerdicts, snippetRefOf } from "#/decision/index.ts";
import type { Answer, DecisionRequest, DecisionResponse } from "#/decision/index.ts";
import { Answer as AnswerSchema } from "#/read-answer.ts";

/** @hime5 oxlint-plugin-decision.cache.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 oxlint-plugin-decision.cache.version */
const CACHE_VERSION = 8;
/**
 * @hime5 oxlint-plugin-decision.cache.dir
 * @internal
 */
export const CACHE_DIR = `node_modules/.cache/${PREFIX}`;

/** @hime5 oxlint-plugin-decision.cache.answers-file */
const ANSWERS_FILE = "answers.db";

/** @internal */
export const answerStore: Layer.Layer<SqliteStore> = sqliteStore({
  file: `${CACHE_DIR}/${ANSWERS_FILE}`,
}).pipe(Layer.orDie);

const encodeJson = (value: unknown): Effect.Effect<string> =>
  Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))(value).pipe(Effect.orDie);

const contextOf = (request: DecisionRequest, ref: string): Option.Option<string> =>
  pipe(Option.fromUndefinedOr(request.state.contexts), Option.flatMap(Rec.get(ref)));

const keyOf = (endpoint: string, request: DecisionRequest, id: string): unknown => {
  const ref = snippetRefOf(id);
  return {
    version: CACHE_VERSION,
    endpoint,
    model: request.model,
    snippet: request.state.snippets[ref],
    context: Option.getOrNull(contextOf(request, ref)),
    question: request.questions[id],
  };
};

const cacheKey = Effect.fn("cacheKey")(function* cacheKey(key: unknown) {
  const digest = yield* Digest.Digest;
  const json = yield* encodeJson(key);
  return yield* digest.digestHex(Digest.sha256, new TextEncoder().encode(json));
});

/** @hime5 oxlint-plugin-decision.cache.cached-answer-schema */
const CachedAnswerSchema = Schema.Struct({ model: Schema.NonEmptyString, answer: AnswerSchema });

/**
 * @hime5 oxlint-plugin-decision.cache.cached-answer
 * @internal
 */
export interface CachedAnswer {
  readonly model: string;
  readonly answer: Answer;
}

const decodeCached = Schema.decodeOption(Schema.fromJsonString(CachedAnswerSchema));

/**
 * @hime5 oxlint-plugin-decision.cache.question-cache
 * @internal
 */
export interface QuestionCache {
  readonly id: string;
  readonly key: string;
  readonly cached: Option.Option<CachedAnswer>;
}

/** @internal */
export const isComplete: {
  (request: DecisionRequest): (response: DecisionResponse) => boolean;
  (response: DecisionResponse, request: DecisionRequest): boolean;
} = Fn.dual(DATA_FIRST_ARITY, (response: DecisionResponse, request: DecisionRequest): boolean =>
  Option.liftThrowable(() => parseVerdicts(response, request).complete)().pipe(
    Option.getOrElse(() => false),
  ),
);

const keptFor =
  (refs: readonly string[]) =>
  <Value>(record: Readonly<Record<string, Value>>): Record<string, Value> =>
    pipe(
      record,
      Rec.filter((_value, ref) => refs.includes(ref)),
    );

/** @internal */
export const missingRequest: {
  (missing: readonly string[]): (request: DecisionRequest) => DecisionRequest;
  (request: DecisionRequest, missing: readonly string[]): DecisionRequest;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (request: DecisionRequest, missing: readonly string[]): DecisionRequest => {
    const refs = pipe(missing, Arr.map(snippetRefOf));
    const kept = keptFor(refs);
    return {
      ...request,
      state: {
        ...request.state,
        snippets: kept(request.state.snippets),
        ...pipe(
          Option.fromUndefinedOr(request.state.contexts),
          Option.match({
            onNone: () => ({}),
            onSome: (contexts) => ({ contexts: kept(contexts) }),
          }),
        ),
      },
      questions: pipe(
        request.questions,
        Rec.filter((_question, id) => missing.includes(id)),
      ),
    };
  },
);

const validFor =
  (request: DecisionRequest, id: string) =>
  ({ model, answer }: CachedAnswer): boolean =>
    isComplete({ model, answers: { [id]: answer } }, pipe(request, missingRequest([id])));

const readOne = Effect.fn("readOne")(function* readOne(
  endpoint: string,
  request: DecisionRequest,
  id: string,
) {
  const store = yield* KeyValueStore.KeyValueStore;
  const key = yield* cacheKey(keyOf(endpoint, request, id));
  const text = yield* store.get(key).pipe(Effect.option);
  const cached: Option.Option<CachedAnswer> = pipe(
    text,
    Option.flatMap(Option.fromUndefinedOr),
    Option.flatMap(decodeCached),
    Option.filter(validFor(request, id)),
  );
  return { id, key, cached } satisfies QuestionCache;
});

/** @internal */
export const readCache = Effect.fn("readCache")(function* readCache(
  endpoint: string,
  request: DecisionRequest,
) {
  return yield* Effect.forEach(
    Rec.keys(request.questions),
    (id) => readOne(endpoint, request, id),
    {
      concurrency: "unbounded",
    },
  );
});

/** @internal */
export const cachedAnswers = (
  entries: readonly QuestionCache[],
): Readonly<Record<string, Answer>> =>
  Rec.fromEntries(
    pipe(
      entries,
      Arr.flatMap(({ id, cached }) =>
        pipe(
          cached,
          Option.map(({ answer }) => [id, answer] as const),
          Option.toArray,
        ),
      ),
    ),
  );

/** @internal */
export const writeCache = Effect.fn("writeCache")(function* writeCache(
  key: string,
  cached: CachedAnswer,
) {
  const store = yield* KeyValueStore.KeyValueStore;
  const json = yield* encodeJson(cached);
  yield* store.set(key, json);
});

/**
 * @hime5 oxlint-plugin-decision.cache.cache-services
 * @internal
 */
export type CacheServices = Digest.Digest | KeyValueStore.KeyValueStore;
