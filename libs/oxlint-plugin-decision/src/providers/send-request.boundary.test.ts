import { layerTest } from "@effect/platform-node/NodeHttpServer";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { ConfigProvider, Effect, Layer, Option, Ref, Schema } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import type { HttpServerError } from "effect/http";

import { AppContexts } from "./app-context.ts";
import { providerNamed } from "./decision-model.ts";
import { sendRequest } from "./index.ts";
import type { WireRequest } from "./wire.ts";

/** @hime5 oxlint-plugin-decision.test.send-request.unauthorized */
const UNAUTHORIZED = 401;

/** @hime5 oxlint-plugin-decision.test.send-request.key */
const KEY = "sk-or-test";

/** @hime5 oxlint-plugin-decision.test.send-request.answers */
const ANSWERS = { first: { type: "noul", noul: 0.95 }, second: { type: "refusal" } };

/** @hime5 oxlint-plugin-decision.test.send-request.model */
const MODEL = "typesafe/jev-1.16";

/** @hime5 oxlint-plugin-decision.test.send-request.wire */
const WIRE: WireRequest = {
  state: { snippets: { main: "const value = 1;" } },
  questions: {
    first: { type: "noul", instructions: "Is it bad?" },
    second: { type: "noul", instructions: "Is it worse?" },
  },
};

/** @hime5 oxlint-plugin-decision.test.send-request.logged-call */
interface LoggedCall {
  readonly url: string;
  readonly authorization: string;
  readonly model: string;
}

/** @hime5 oxlint-plugin-decision.test.send-request.body */
const Body = Schema.Struct({ model: Schema.String });

/** @hime5 oxlint-plugin-decision.test.send-request.calls */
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
    answers: ANSWERS,
    usage: { input_tokens: 1, output_tokens: 1 },
  });
});

/** @hime5 oxlint-plugin-decision.test.send-request.mock-layer */
const MockLayer = HttpRouter.serve(HttpRouter.add("POST", "/api/v1/decisions", handler), {
  disableLogger: true,
  disableListenLog: true,
}).pipe(Layer.provideMerge(layerTest), Layer.provideMerge(Layer.mock(AppContexts, {})));

const askWith = Effect.fn(function* askWith(key: string) {
  const provider = ConfigProvider.fromUnknown({
    OPENROUTER_BASE_URL: "/api/v1/",
    OPENROUTER_API_KEY: key,
  });
  const endpoint = yield* providerNamed("openrouter").endpoint.parse(provider);
  return yield* sendRequest(
    { provider: "openrouter", model: MODEL, endpoint, cwd: "." },
    WIRE,
  ).pipe(Effect.provideService(ConfigProvider.ConfigProvider, provider));
});

/** @hime5 oxlint-plugin-decision.test.send-request.sends-bearer */
const sendsBearer = Effect.gen(function* check() {
  yield* Ref.set(calls, []);
  const response = yield* askWith(KEY);
  deepStrictEqual(response, { model: "typesafe/jev-1.16-20260917", answers: ANSWERS });
  const logged = yield* Ref.get(calls);
  deepStrictEqual(logged, [
    { url: "/api/v1/decisions", authorization: `Bearer ${KEY}`, model: MODEL },
  ]);
});

/** @hime5 oxlint-plugin-decision.test.send-request.reports-error-message */
const reportsErrorMessage = Effect.gen(function* check() {
  const failure = yield* Effect.flip(askWith("wrong"));
  deepStrictEqual(failure, {
    cause: {
      kind: "unauthorized",
      status: UNAUTHORIZED,
      message: "No auth credentials found",
    },
    retryAfterMs: Option.none(),
  });
});

layer(MockLayer)("OpenRouter Decisions API", (it) => {
  it.effect("sends the key as a bearer token and hands on every answer", () => sendsBearer);

  it.effect("reports the message of an error body", () => reportsErrorMessage);
});
