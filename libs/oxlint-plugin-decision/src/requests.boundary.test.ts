import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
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
  { ...LOG_RULE, id: "leaks", question: "Does this call leak?", context: { scope: "file" } },
];

/** @hime5 oxlint-plugin-decision.test.requests.context-note */
const CONTEXT_NOTE =
  "state.contexts.c0 shows the source around it; use it only to understand the snippet.";

const logQuestion = (id: string, ref: string, snippet: string): object => ({
  id,
  type: "noul",
  instructions: `Consider only snippet "${ref}" in state.snippets. Does this call log?`,
  choices: [],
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
    model: "openrouter/acme/decider",
    sentAs: {
      path: "/api/v1/decisions",
      authorization: "Bearer openrouter-key",
      model: "acme/decider",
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

layer(nodeServices, { excludeTestServices: true })("a request to", (it) => {
  it.effect.each(PROVIDERS)("$model has the shape of its provider", sendsTheRequest);
});
