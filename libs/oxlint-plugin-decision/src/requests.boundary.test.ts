import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual } from "@effect/vitest/utils";
import { outputOf } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, no } from "@r_masseater/oxlint-trial/replies";
import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Order, pipe } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.requests.source */
const SOURCE = "log(1);\nlog(2);\n";

/** @hime5 oxlint-plugin-decision.test.requests.rules */
const RULES = [
  LOG_RULE,
  {
    ...LOG_RULE,
    id: "leaks",
    question: "Does this call leak?",
    letTheModelReadTheWholeFile: true,
    context: { scope: "file" },
  },
];

/** @hime5 oxlint-plugin-decision.test.requests.context-note */
const CONTEXT_NOTE =
  "state.contexts.c0 shows the source around it; use it only to understand the snippet.";

const logQuestion = (id: string, ref: string, snippet: string): object => ({
  id,
  type: "noul",
  instructions: `Consider only snippet "${ref}" in state.snippets. Does this call log?`,
  choices: {},
  snippet,
});

const leakQuestion = (id: string, ref: string, snippet: string): object => ({
  ...logQuestion(id, ref, snippet),
  instructions: `Consider only snippet "${ref}" in state.snippets. ${CONTEXT_NOTE} Does this call leak?`,
});

/** @hime5 oxlint-plugin-decision.test.requests.of-the-file */
const OF_THE_FILE: readonly { readonly state: object; readonly asked: unknown }[] = [
  {
    state: { snippets: { s0: "log(1)", s1: "log(2)" }, contexts: { c0: SOURCE } },
    asked: [
      logQuestion("s0", "s0", "log(1)"),
      leakQuestion("s0_2", "s0", "log(1)"),
      logQuestion("s1", "s1", "log(2)"),
      leakQuestion("s1_2", "s1", "log(2)"),
    ],
  },
];

/** @hime5 oxlint-plugin-decision.test.requests.of-each-snippet */
const OF_EACH_SNIPPET: typeof OF_THE_FILE = pipe(
  ["log(1)", "log(2)"],
  Arr.flatMap((snippet) => [
    { state: { snippets: { s0: snippet } }, asked: [logQuestion("s0", "s0", snippet)] },
    {
      state: { snippets: { s0: snippet }, contexts: { c0: SOURCE } },
      asked: [leakQuestion("s0", "s0", snippet)],
    },
  ]),
);

/** @hime5 oxlint-plugin-decision.test.requests.providers */
const PROVIDERS = [
  {
    model: "typesafe/jev-latest",
    sentAs: { path: "/v1/systemone", authorization: "Bearer typesafe-key", model: "jev-latest" },
    bodies: OF_THE_FILE,
  },
  {
    model: "openrouter/typesafe/jev-1.16",
    sentAs: {
      path: "/api/v1/decisions",
      authorization: "Bearer openrouter-key",
      model: "typesafe/jev-1.16",
    },
    bodies: OF_THE_FILE,
  },
  {
    model: "openrouter/~typesafe/jev-latest",
    sentAs: {
      path: "/api/v1/decisions",
      authorization: "Bearer openrouter-key",
      model: "~typesafe/jev-latest",
    },
    bodies: OF_THE_FILE,
  },
  {
    model: "openrouter/acme/decider",
    sentAs: {
      path: "/api/v1/decisions",
      authorization: "Bearer openrouter-key",
      model: "acme/decider",
    },
    bodies: OF_EACH_SNIPPET,
  },
  {
    model: "openrouter/not-typesafe/jev-latest",
    sentAs: {
      path: "/api/v1/decisions",
      authorization: "Bearer openrouter-key",
      model: "not-typesafe/jev-latest",
    },
    bodies: OF_EACH_SNIPPET,
  },
  {
    model: "cloudflare/@cf/cloudflare/clef-flash",
    sentAs: {
      path: "/client/v4/accounts/account-id/ai/run/@cf/cloudflare/clef-flash",
      authorization: "Bearer cloudflare-token",
      model: "clef-flash",
    },
    bodies: OF_EACH_SNIPPET,
  },
] as const;

const inOrder = (bodies: readonly { readonly asked: unknown }[]): readonly unknown[] =>
  Arr.sort(
    bodies,
    Order.mapInput(Order.String, ({ asked }: { readonly asked: unknown }) => toJson(asked)),
  );

const sendsTheRequest = Effect.fn(function* test({
  model,
  sentAs,
  bodies,
}: Readonly<(typeof PROVIDERS)[number]>) {
  const { env, requests } = yield* fakeProvider(answering(no));
  const setup = { model, rules: RULES };
  const run = yield* lintOnce({ files: { "a.js": SOURCE }, setup, env });
  const received = yield* requests;
  const headings = pipe(
    received,
    Arr.map((one) => ({
      path: one.path,
      authorization: one.headers["authorization"],
      model: one.model,
    })),
  );
  const sent = pipe(
    received,
    Arr.map(({ state, asked }) => ({ state, asked })),
  );
  deepStrictEqual(Arr.dedupe(headings), [sentAs], outputOf(run));
  deepStrictEqual(inOrder(sent), inOrder(bodies));
});

/** @hime5 oxlint-plugin-decision.test.requests.nowhere */
const NOWHERE = {
  HTTPS_PROXY: "http://127.0.0.1:1",
  https_proxy: "http://127.0.0.1:1",
  NO_PROXY: "",
  no_proxy: "",
  NODE_USE_ENV_PROXY: "1",
  TYPESAFE_API_KEY: "key",
  OPENROUTER_API_KEY: "key",
  CLOUDFLARE_API_TOKEN: "key",
  CLOUDFLARE_ACCOUNT_ID: "account",
};

/** @hime5 oxlint-plugin-decision.test.requests.addresses */
const ADDRESSES = [
  { model: "typesafe/jev-latest", url: "https://api.typesafe.ai/v1/systemone" },
  {
    model: "openrouter/acme/decider",
    url: "https://gateway.ai.cloudflare.com/v1/account/default/openrouter/v1/decisions",
  },
  {
    model: "cloudflare/@cf/cloudflare/clef",
    url: "https://api.cloudflare.com/client/v4/accounts/account/ai/run/@cf/cloudflare/clef",
  },
] as const;

const goesToTheProvider = Effect.fn(function* test({ model, url }: (typeof ADDRESSES)[number]) {
  const setup = { model, rules: RULES };
  const run = yield* lintOnce({ files: { "a.js": SOURCE }, setup, env: NOWHERE });
  assertInclude(run.stderr, `network: Transport error (POST ${url})`);
});

/** @hime5 oxlint-plugin-decision.test.requests.base-urls */
const BASE_URLS = [
  { model: "typesafe/jev-latest", name: "TYPESAFE_BASE_URL", path: "/v1/systemone" },
  { model: "openrouter/acme/decider", name: "OPENROUTER_BASE_URL", path: "/api/v1/decisions" },
  {
    model: "cloudflare/@cf/cloudflare/clef",
    name: "CLOUDFLARE_API_BASE_URL",
    path: "/client/v4/accounts/account-id/ai/run/@cf/cloudflare/clef",
  },
] as const;

const forgivesSlashes = Effect.fn(function* test({
  model,
  name,
  path,
}: (typeof BASE_URLS)[number]) {
  const { env, requests } = yield* fakeProvider(answering(no));
  const base = `${env[name] ?? ""}//`;
  const setup = { model, rules: [LOG_RULE] };
  yield* lintOnce({ files: { "a.js": "log(1);\n" }, setup, env: { ...env, [name]: base } });
  const received = yield* requests;
  deepStrictEqual(
    pipe(
      received,
      Arr.map((one) => one.path),
    ),
    [path],
  );
});

layer(nodeServices, { excludeTestServices: true })("a request to", (it) => {
  it.effect.each(PROVIDERS)("$model has the shape of its provider", sendsTheRequest);

  it.effect.each(ADDRESSES)("$model goes to $url by default", goesToTheProvider);

  it.effect.each(BASE_URLS)("$model may have slashes at the end of $name", forgivesSlashes);
});
