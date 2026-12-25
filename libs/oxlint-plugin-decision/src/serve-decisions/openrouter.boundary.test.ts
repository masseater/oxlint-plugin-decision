import { layerTest } from "@effect/platform-node/NodeHttpServer";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  Layer,
  Option,
  Ref,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { Config } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import type { HttpClient, HttpServerError } from "effect/http";

import type { DecisionResponse, WireRequest } from "#/decision/index.ts";

import { openrouterEndpoint, sendOpenrouter } from "./openrouter.ts";

/** @hime5 oxlint-plugin-decision.test.openrouter.unauthorized */
const UNAUTHORIZED = 401;

/** @hime5 oxlint-plugin-decision.test.openrouter.likely */
const LIKELY = 0.95;

/** @hime5 oxlint-plugin-decision.test.openrouter.key */
const KEY = "sk-or-test";

/** @hime5 oxlint-plugin-decision.test.openrouter.wire */
const WIRE: WireRequest = {
  model: "typesafe/jev-1.16",
  state: { snippets: { main: "const value = 1;" } },
  questions: {
    first: { type: "noul", instructions: "Is it bad?" },
    second: { type: "noul", instructions: "Is it worse?" },
  },
};

/** @hime5 oxlint-plugin-decision.test.openrouter.logged-call */
interface LoggedCall {
  readonly url: string;
  readonly authorization: string;
  readonly model: string;
}

/** @hime5 oxlint-plugin-decision.test.openrouter.body */
const Body = Schema.Struct({ model: Schema.String });

/** @hime5 oxlint-plugin-decision.test.openrouter.calls */
const calls = Ref.makeUnsafe<readonly LoggedCall[]>([]);

const handler: Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  HttpServerError.HttpServerError | Schema.SchemaError,
  HttpServerRequest.HttpServerRequest
> = Effect.gen(function* handle() {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const json = yield* request.json;
  const body = yield* Schema.decodeUnknownEffect(Body)(json);
  const authorization = Option.getOrElse(
    Option.fromUndefinedOr(request.headers["authorization"]),
    () => "",
  );
  yield* Ref.update(calls, (log) => [
    ...log,
    { url: request.url, authorization, model: body.model },
  ]);
  if (authorization !== `Bearer ${KEY}`) {
    return HttpServerResponse.jsonUnsafe(
      { error: { code: UNAUTHORIZED, message: "No auth credentials found" } },
      { status: UNAUTHORIZED },
    );
  }
  return HttpServerResponse.jsonUnsafe({
    id: "gen-dec-1",
    model: `${body.model}-20260917`,
    provider: "TypeSafe",
    answers: { first: { type: "noul", noul: LIKELY }, second: { type: "refusal" } },
    usage: { input_tokens: 1, output_tokens: 1 },
  });
});

/** @hime5 oxlint-plugin-decision.test.openrouter.mock-layer */
const MockLayer = HttpRouter.serve(HttpRouter.add("POST", "/api/v1/decisions", handler), {
  disableLogger: true,
  disableListenLog: true,
}).pipe(Layer.provideMerge(layerTest));

const configured = (baseUrl: string, key: string): ConfigProvider.ConfigProvider =>
  ConfigProvider.fromUnknown({ OPENROUTER_BASE_URL: baseUrl, OPENROUTER_API_KEY: key });

const askWith = (
  key: string,
): Effect.Effect<DecisionResponse, Config.ConfigError | string, HttpClient.HttpClient> =>
  Effect.gen(function* ask() {
    const provider = configured("/api/v1/", key);
    const endpoint = yield* openrouterEndpoint.parse(provider);
    return yield* sendOpenrouter(endpoint, WIRE).pipe(
      Effect.provideService(ConfigProvider.ConfigProvider, provider),
    );
  });

/** @hime5 oxlint-plugin-decision.test.openrouter.sends-bearer-and-drops-refusals */
const sendsBearerAndDropsRefusals = Effect.gen(function* check() {
  yield* Ref.set(calls, []);
  const response = yield* askWith(KEY);
  deepStrictEqual(response, {
    model: "typesafe/jev-1.16-20260917",
    answers: { first: { type: "noul", noul: LIKELY } },
  });
  const logged = yield* Ref.get(calls);
  deepStrictEqual(
    pipe(
      logged,
      Arr.map(({ url, authorization, model }) => ({ url, authorization, model })),
    ),
    [{ url: "/api/v1/decisions", authorization: `Bearer ${KEY}`, model: WIRE.model }],
  );
});

/** @hime5 oxlint-plugin-decision.test.openrouter.reports-error-message */
const reportsErrorMessage = askWith("wrong").pipe(
  Effect.flip,
  Effect.map((failure) => Str.includes("No auth credentials found")(String(failure))),
  Effect.tap((found) =>
    Effect.sync(() => {
      deepStrictEqual(found, true);
    }),
  ),
);

layer(MockLayer)("OpenRouter Decisions API", (it) => {
  it.effect(
    "sends the key as a bearer token and drops refused answers",
    () => sendsBearerAndDropsRefusals,
  );

  it.effect("reports the message of an error body", () => reportsErrorMessage);
});
