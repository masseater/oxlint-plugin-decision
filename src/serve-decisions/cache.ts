import {
  Array as Arr,
  Clock,
  Effect,
  FileSystem,
  Function as Fn,
  Option,
  Path,
  Record as Rec,
  Schema,
  pipe,
} from "effect";
import { Digest } from "effect/crypto";

import { AnswerSchema, PREFIX, parseVerdicts, snippetRefOf } from "#/decision/index.ts";
import type { Answer, DecisionRequest, DecisionResponse } from "#/decision/index.ts";

/**
 * Argument count at which the dual helpers treat a call as data-first.
 * @hime5 oxlint-plugin-decision.cache.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Number mixed into every cache key, raised to invalidate answers stored in an older format.
 * @hime5 oxlint-plugin-decision.cache.version
 */
const CACHE_VERSION = 8;
/**
 * Directory under node_modules where decision answers are kept between lint runs.
 * @internal
 * @hime5 oxlint-plugin-decision.cache.dir
 */
export const CACHE_DIR = `node_modules/.cache/${PREFIX}`;

/** Serializes any value to JSON text, dying on values that cannot be encoded. */
const encodeJson = (value: unknown): Effect.Effect<string> =>
  Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))(value).pipe(Effect.orDie);

/** Looks up the context a request sends for one snippet, if any. */
const contextOf = (request: DecisionRequest, ref: string): Option.Option<string> =>
  pipe(Option.fromUndefinedOr(request.state.contexts), Option.flatMap(Rec.get(ref)));

/**
 * Gathers everything that determines one question's answer, so a change to any of it misses the
 * cache.
 */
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

/** Path of the file holding one question's answer, named by a SHA-256 of its key. */
const cacheFile = Effect.fn("cacheFile")(function* cacheFile(key: unknown) {
  const digest = yield* Digest.Digest;
  const path = yield* Path.Path;
  const json = yield* encodeJson(key);
  const hash = yield* digest.digestHex(Digest.sha256, new TextEncoder().encode(json));
  return path.resolve(CACHE_DIR, `${hash}.json`);
});

/** Shape of a stored answer file, used to decode it. */
const CachedAnswerSchema = Schema.Struct({ model: Schema.NonEmptyString, answer: AnswerSchema });

/**
 * An answer stored on disk together with the model that gave it.
 * @internal
 */
export interface CachedAnswer {
  readonly model: string;
  readonly answer: Answer;
}

/** Parses a stored answer file, yielding nothing when it is malformed. */
const decodeCached = Schema.decodeOption(Schema.fromJsonString(CachedAnswerSchema));

/**
 * One question's cache lookup: its file and the answer found there, if valid.
 * @internal
 */
export interface QuestionCache {
  readonly id: string;
  readonly file: string;
  readonly cached: Option.Option<CachedAnswer>;
}

/**
 * Tells whether a response answers every question of a request, treating unparseable responses as
 * incomplete.
 * @internal
 */
export const isComplete: {
  (request: DecisionRequest): (response: DecisionResponse) => boolean;
  (response: DecisionResponse, request: DecisionRequest): boolean;
} = Fn.dual(DATA_FIRST_ARITY, (response: DecisionResponse, request: DecisionRequest): boolean =>
  Option.liftThrowable(() => parseVerdicts(response, request).complete)().pipe(
    Option.getOrElse(() => false),
  ),
);

/** Restricts a record keyed by snippet ref to the given refs. */
const keptFor =
  (refs: readonly string[]) =>
  <Value>(record: Readonly<Record<string, Value>>): Record<string, Value> =>
    pipe(
      record,
      Rec.filter((_value, ref) => refs.includes(ref)),
    );

/**
 * Narrows a request to the questions not yet answered and the snippets and contexts they need.
 * @internal
 */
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

/** Accepts a stored answer only when it still completes its question on its own. */
const validFor =
  (request: DecisionRequest, id: string) =>
  ({ model, answer }: CachedAnswer): boolean =>
    isComplete({ model, answers: { [id]: answer } }, pipe(request, missingRequest([id])));

/** Reads and validates the stored answer of one question. */
const readOne = Effect.fn("readOne")(function* readOne(
  endpoint: string,
  request: DecisionRequest,
  id: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const file = yield* cacheFile(keyOf(endpoint, request, id));
  const text = yield* fs.readFileString(file).pipe(Effect.option);
  const cached: Option.Option<CachedAnswer> = pipe(
    text,
    Option.flatMap(decodeCached),
    Option.filter(validFor(request, id)),
  );
  return { id, file, cached } satisfies QuestionCache;
});

/**
 * Looks up stored answers for every question of a request concurrently.
 * @internal
 */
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

/**
 * Collects the found answers by question id, skipping cache misses.
 * @internal
 */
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

/**
 * Stores an answer atomically by writing a temporary file and renaming it into place.
 * @internal
 */
export const writeCache = Effect.fn("writeCache")(function* writeCache(
  file: string,
  cached: CachedAnswer,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const now = yield* Clock.currentTimeMillis;
  const temp = `${file}.tmp-${String(now)}`;
  const json = yield* encodeJson(cached);
  yield* fs.makeDirectory(path.dirname(file), { recursive: true });
  yield* fs.writeFileString(temp, json);
  yield* fs.rename(temp, file);
});

/**
 * Services the cache needs to hash keys and read and write files.
 * @internal
 */
export type CacheServices = Digest.Digest | FileSystem.FileSystem | Path.Path;
