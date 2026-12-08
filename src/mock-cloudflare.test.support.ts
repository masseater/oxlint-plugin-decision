import { layerTest } from "@effect/platform-node/NodeHttpServer";
import {
  Array as Arr,
  Boolean as Bool,
  Context,
  Effect,
  Layer,
  Number as Num,
  Option,
  Record as Rec,
  Ref,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import type { HttpServerError } from "effect/http";

import type { TestError } from "./oxlint.test.support.ts";

/** Answer the mock gives to every question, chosen by the API token. */
type Reply = "yes" | "no";

/**
 * HTTP status returned for a rejected token.
 * @hime5 oxlint-plugin-decision.test.mock-cloudflare.unauthorized
 */
const UNAUTHORIZED = 401;

/**
 * HTTP status returned when the spend limit is exceeded or the mock is busy.
 * @hime5 oxlint-plugin-decision.test.mock-cloudflare.too-many-requests
 */
const TOO_MANY_REQUESTS = 429;

/**
 * Request count before the mock has been called.
 * @hime5 oxlint-plugin-decision.test.mock-cloudflare.no-hits
 */
const NO_HITS = 0;

/**
 * Count of the first request, which the busy token answers with a retry.
 * @hime5 oxlint-plugin-decision.test.mock-cloudflare.first-hit
 */
const FIRST_HIT = 1;

/**
 * Probability given to the answer the mock picks.
 * @hime5 oxlint-plugin-decision.test.mock-cloudflare.likely
 */
const LIKELY = 0.95;

/**
 * Probability given to answers the mock does not pick.
 * @hime5 oxlint-plugin-decision.test.mock-cloudflare.unlikely
 */
const UNLIKELY = 0.05;

/** Choice labels of a question mapped to their optional explanation. */
const Criteria = Schema.Record(Schema.String, Schema.NullOr(Schema.String));

/** One question of a Workers AI run, with its kind, instructions and optional choice criteria. */
const Question = Schema.Struct({
  type: Schema.String,
  instructions: Schema.String,
  criteria: Schema.optional(Criteria),
});

/** Request body the plugin sends to the Workers AI run endpoint. */
const RunBody = Schema.Struct({
  model: Schema.String,
  state: Schema.Unknown,
  questions: Schema.Record(Schema.String, Question),
});

/**
 * Decoded request body of one Workers AI run.
 * @internal
 */
export type Body = typeof RunBody.Type;

/**
 * One request the mock received, with its URL, headers that matter and body.
 * @internal
 */
export interface LoggedRun {
  readonly url: string;
  readonly authorization: string;
  readonly gateway: string;
  readonly metadata: string;
  readonly body: Body;
}

/** State of the mock server: the requests it logged, how many it served and its base URL. */
interface MockShape {
  readonly log: Ref.Ref<readonly LoggedRun[]>;
  readonly hits: Ref.Ref<number>;
  readonly baseURL: string;
}

/** @internal */
export class MockCloudflare extends Context.Service<MockCloudflare, MockShape>()(
  "@r_masseater/oxlint-plugin-decision/mock-cloudflare.test.support/MockCloudflare",
) {}

/** Gives the probability for a yes-or-no question from the chosen reply. */
const yesOf = (reply: Reply): number =>
  Bool.match(reply === "yes", { onTrue: () => LIKELY, onFalse: () => UNLIKELY });

/**
 * Answers one question, picking the last label of a choice question or a probability for a
 * yes-or-no question.
 */
const answerOf = (reply: Reply, question: Body["questions"][string]): object => {
  if (question.type !== "choice") {
    return { type: "noul", noul: yesOf(reply) };
  }
  const labels = Rec.keys(question.criteria ?? {});
  const choice = Option.getOrElse(Arr.last(labels), () => "");
  return {
    type: "choice",
    choice,
    confidence: LIKELY,
    probabilities: Rec.fromEntries(
      pipe(
        labels,
        Arr.map(
          (label) =>
            [
              label,
              Bool.match(label === choice, { onTrue: () => LIKELY, onFalse: () => UNLIKELY }),
            ] as const,
        ),
      ),
    ),
  };
};

/** Builds a successful Workers AI response that answers every question of the request. */
const resultOf = (body: Body, reply: Reply): object => ({
  success: true,
  errors: [],
  result: {
    model: body.model,
    answers: pipe(
      body.questions,
      Rec.map((question) => answerOf(reply, question)),
    ),
    usage: { input_tokens: 1, output_tokens: 0 },
  },
});

/** Picks a no reply for tokens starting with no and a yes reply otherwise. */
const replyOf = (token: string): Reply =>
  Bool.match(Str.startsWith("no")(token), { onTrue: () => "no", onFalse: () => "yes" });

/**
 * Answers a request according to its token: authentication error, spend limit, one busy retry or a
 * normal answer.
 */
const replyFor = (
  body: Body,
  token: string,
  hits: number,
): HttpServerResponse.HttpServerResponse => {
  if (token === "denied") {
    return HttpServerResponse.jsonUnsafe(
      { success: false, errors: [{ message: "Authentication error" }] },
      { status: UNAUTHORIZED },
    );
  }
  if (token === "spent") {
    return HttpServerResponse.jsonUnsafe(
      {
        success: false,
        result: {},
        messages: [],
        errors: [
          {
            message:
              "Spend limit exceeded: rule 'rule-id' (cost limit 0.11 per 86400s, sliding) for internal-workers-ai @cf/cloudflare/clef-flash",
            code: 2045,
          },
        ],
      },
      { status: TOO_MANY_REQUESTS },
    );
  }
  if (token === "busy" && hits === FIRST_HIT) {
    return HttpServerResponse.jsonUnsafe(
      {},
      { status: TOO_MANY_REQUESTS, headers: { "retry-after-ms": "10" } },
    );
  }
  return HttpServerResponse.jsonUnsafe(resultOf(body, replyOf(token)));
};

/** Logs each request, counts it and answers it by its token. */
const handler = (
  state: MockShape,
): Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  HttpServerError.HttpServerError | Schema.SchemaError,
  HttpServerRequest.HttpServerRequest
> =>
  Effect.gen(function* handle() {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const json = yield* request.json;
    const body = yield* Schema.decodeUnknownEffect(RunBody)(json);
    const header = (name: string): string =>
      Option.getOrElse(Option.fromUndefinedOr(request.headers[name]), () => "");
    const authorization = header("authorization");
    const gateway = header("cf-aig-gateway-id");
    const metadata = header("cf-aig-metadata");
    yield* Ref.update(state.log, (log) => [
      ...log,
      { url: request.url, authorization, gateway, metadata, body },
    ]);
    const hits = yield* Ref.updateAndGet(state.hits, (count) => Num.sum(count, FIRST_HIT));
    return replyFor(body, Str.replace("Bearer ", "")(authorization), hits);
  });

/**
 * Creates the mock's empty log, request counter and base URL on the test server.
 * @hime5 oxlint-plugin-decision.test.mock-cloudflare.mock-live
 */
const MockLive = Layer.effect(
  MockCloudflare,
  Effect.gen(function* make() {
    const log = yield* Ref.make<readonly LoggedRun[]>([]);
    const hits = yield* Ref.make(NO_HITS);
    const baseURL = yield* HttpServer.addressFormattedWith((address) =>
      Effect.succeed(`${address}/client/v4`),
    );
    return { log, hits, baseURL };
  }),
);

/**
 * Serves the Workers AI run route of the mock on the test HTTP server.
 * @hime5 oxlint-plugin-decision.test.mock-cloudflare.routes
 */
const routes = Layer.unwrap(
  Effect.gen(function* serve() {
    const state = yield* MockCloudflare;
    return HttpRouter.serve(
      HttpRouter.add("POST", "/client/v4/accounts/:account/ai/run/*", handler(state)),
      { disableLogger: true, disableListenLog: true },
    );
  }),
);

/**
 * Test HTTP server that stands in for the Cloudflare API together with its state.
 * @internal
 * @hime5 oxlint-plugin-decision.test.mock-cloudflare.layer
 */
export const MockCloudflareLayer = routes.pipe(
  Layer.provideMerge(MockLive),
  Layer.provideMerge(layerTest),
);

/**
 * Requests the mock has received so far, in order.
 * @internal
 * @hime5 oxlint-plugin-decision.test.mock-cloudflare.logged-runs
 */
export const loggedRuns: Effect.Effect<readonly LoggedRun[], TestError, MockCloudflare> =
  Effect.gen(function* logged() {
    const { log } = yield* MockCloudflare;
    return yield* Ref.get(log);
  });

/**
 * Environment variables that point the plugin at the mock with the given token.
 * @internal
 */
export const cloudflareEnv = (
  token: string,
): Effect.Effect<Readonly<Record<string, string>>, never, MockCloudflare> =>
  MockCloudflare.pipe(
    Effect.map(({ baseURL }) => ({
      CLOUDFLARE_API_TOKEN: token,
      CLOUDFLARE_ACCOUNT_ID: "account-id",
      CLOUDFLARE_API_BASE_URL: baseURL,
    })),
  );
