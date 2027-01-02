import { layerTest } from "@effect/platform-node/NodeHttpServer";
import { toIncomingMessage } from "@effect/platform-node/NodeHttpServerRequest";
import { groupsOf } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Layer, Option, Record as Rec, Ref, Schema, pipe } from "effect";
import type { Scope } from "effect";
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";

/** @hime5 oxlint-trial.provider.env */
type Env = Readonly<Record<string, string>>;

/** @hime5 oxlint-trial.provider.headers */
type Headers = Readonly<Record<string, string>>;

/** @hime5 oxlint-trial.provider.snippet-ref */
const SNIPPET_REF = /(?:snippet "|state\.snippets\.)(?<ref>\w+)/u;

/** @hime5 oxlint-trial.provider.texts */
const Texts = Schema.Record(Schema.String, Schema.String);

/** @hime5 oxlint-trial.provider.question */
const Question = Schema.Struct({
  type: Schema.String,
  instructions: Schema.String,
  criteria: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});

/** @hime5 oxlint-trial.provider.body */
const Body = Schema.Struct({
  model: Schema.String,
  state: Schema.Struct({ snippets: Texts, contexts: Schema.optionalKey(Texts) }),
  questions: Schema.Record(Schema.String, Question),
});

/** @hime5 oxlint-trial.provider.asked */
interface Asked {
  readonly id: string;
  readonly type: string;
  readonly instructions: string;
  readonly choices: Readonly<Record<string, unknown>>;
  readonly snippet: string;
}

/** @hime5 oxlint-trial.provider.received */
interface Received {
  readonly path: string;
  readonly headers: Headers;
  readonly model: string;
  readonly state: typeof Body.Type.state;
  readonly asked: readonly Asked[];
}

/** @hime5 oxlint-trial.provider.reply */
type Reply =
  | {
      readonly kind: "response";
      readonly status: number;
      readonly headers: Headers;
      readonly json: unknown;
    }
  | { readonly kind: "page"; readonly status: number; readonly html: string }
  | { readonly kind: "dropped" }
  | { readonly kind: "broken-off" };

/** @hime5 oxlint-trial.provider.replier */
type Replier = (received: Received) => Effect.Effect<Reply>;

/** @hime5 oxlint-trial.provider.fake-provider */
interface FakeProvider {
  readonly env: Env;
  readonly requests: Effect.Effect<readonly Received[]>;
  readonly asked: Effect.Effect<readonly Asked[]>;
  readonly traces: Effect.Effect<readonly string[]>;
  readonly forget: Effect.Effect<void>;
}

const snippetFor = ({ snippets }: typeof Body.Type.state, instructions: string): string =>
  groupsOf(SNIPPET_REF)(instructions).pipe(
    Option.flatMap(({ ref = "" }) => Rec.get(snippets, ref)),
    Option.getOrElse(() => ""),
  );

/** @hime5 oxlint-trial.provider.receive */
const receive = Effect.gen(function* receive() {
  const { url, headers, json } = yield* HttpServerRequest.HttpServerRequest;
  const { model, state, questions } = yield* json.pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Body)),
  );
  const asked = pipe(
    Rec.toEntries(questions),
    Arr.map(([id, { type, instructions, criteria: choices = {} }]) => ({
      id,
      type,
      instructions,
      choices,
      snippet: snippetFor(state, instructions),
    })),
  );
  return { path: url, headers, model, state, asked };
});

const envFor = (url: string): Env => ({
  TYPESAFE_API_KEY: "typesafe-key",
  TYPESAFE_BASE_URL: url,
  OPENROUTER_API_KEY: "openrouter-key",
  OPENROUTER_BASE_URL: `${url}/api/v1`,
  CLOUDFLARE_API_TOKEN: "cloudflare-token",
  CLOUDFLARE_ACCOUNT_ID: "account-id",
  CLOUDFLARE_API_BASE_URL: `${url}/client/v4`,
});

/** @hime5 oxlint-trial.provider.drop-connection */
const dropConnection = Effect.gen(function* dropConnection() {
  const request = yield* HttpServerRequest.HttpServerRequest;
  toIncomingMessage(request).socket.destroy();
  return yield* Effect.never;
});

/** @hime5 oxlint-trial.provider.shorter-than-named */
const SHORTER_THAN_NAMED = 'HTTP/1.1 200 OK\r\nContent-Length: 1000\r\n\r\n{"answers":';

/** @hime5 oxlint-trial.provider.break-off */
const breakOff = Effect.gen(function* breakOff() {
  const request = yield* HttpServerRequest.HttpServerRequest;
  toIncomingMessage(request).socket.end(SHORTER_THAN_NAMED);
  return yield* Effect.never;
});

const responseOf = (
  reply: Reply,
): Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  never,
  HttpServerRequest.HttpServerRequest
> => {
  if (reply.kind === "dropped") {
    return dropConnection;
  }
  if (reply.kind === "broken-off") {
    return breakOff;
  }
  if (reply.kind === "page") {
    return Effect.succeed(
      HttpServerResponse.text(reply.html, { status: reply.status, contentType: "text/html" }),
    );
  }
  const { status, headers, json } = reply;
  return Effect.succeed(HttpServerResponse.jsonUnsafe(json, { status, headers }));
};

/** @hime5 oxlint-trial.provider.collect-traces */
const collectTraces = Effect.gen(function* collectTraces() {
  const received = yield* Ref.make<readonly string[]>([]);
  const collect = HttpServerRequest.HttpServerRequest.pipe(
    Effect.flatMap(({ text }) => text),
    Effect.flatMap((one) => Ref.update(received, (all) => [...all, one])),
    Effect.as(HttpServerResponse.jsonUnsafe({})),
  );
  return { traces: Ref.get(received), route: HttpRouter.add("POST", "/v1/traces", collect) };
});

export const fakeProvider: (reply: Replier) => Effect.Effect<FakeProvider, never, Scope.Scope> =
  Effect.fn(function* fakeProvider(reply) {
    const received = yield* Ref.make<readonly Received[]>([]);
    const handler = receive.pipe(
      Effect.tap((one) => Ref.update(received, (all) => [...all, one])),
      Effect.flatMap(reply),
      Effect.flatMap(responseOf),
    );
    const { traces, route } = yield* collectTraces;
    const routes = Layer.mergeAll(route, HttpRouter.add("POST", "/*", handler));
    const served = HttpRouter.serve(routes, {
      disableLogger: true,
      disableListenLog: true,
    });
    const context = yield* Layer.build(served.pipe(Layer.provideMerge(layerTest)));
    const url = yield* HttpServer.addressFormattedWith((address) => Effect.succeed(address)).pipe(
      Effect.provideContext(context),
    );
    const requests = Ref.get(received);
    const asked = requests.pipe(Effect.map(Arr.flatMap((one) => one.asked)));
    return { env: envFor(url), requests, asked, traces, forget: Ref.set(received, []) };
  }, Effect.orDie);
