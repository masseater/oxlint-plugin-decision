import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Effect, Match, Option, Record as Rec, String as Str } from "effect";

import { decisionProviders } from "./providers/index.ts";

/** @hime5 oxlint-plugin-decision.test.runtime.timeout-ms */
const TIMEOUT_MS = 5;

/** @hime5 oxlint-plugin-decision.test.runtime.network */
const NETWORK = "network: ";

/** @hime5 oxlint-plugin-decision.test.runtime.one-prefix */
const ONE_PREFIX = 2;

/** @hime5 oxlint-plugin-decision.test.runtime.no-failure */
const NO_FAILURE = 0;

/** @hime5 oxlint-plugin-decision.test.runtime.uncloneable-snippets */
const UNCLONEABLE_SNIPPETS = new Proxy<Readonly<Record<string, string>>>({ snippet: "ok();" }, {});

/** @hime5 oxlint-plugin-decision.test.runtime.reports-worker-failure */
const reportsWorkerFailure = Effect.sync(() => {
  const typesafe = Option.getOrThrow(Rec.get(decisionProviders, "typesafe"));
  const result = typesafe.decide({
    request: {
      model: "jev-latest",
      state: { snippets: UNCLONEABLE_SNIPPETS },
      questions: { snippet: { type: "noul", instructions: "Is it bad?" } },
    },
    timeoutMs: TIMEOUT_MS,
  });
  deepStrictEqual(
    Match.value(result).pipe(
      Match.when({ ok: false }, ({ reason }) => Str.split(reason, NETWORK).length),
      Match.orElse(() => NO_FAILURE),
    ),
    ONE_PREFIX,
  );
});

layer(nodeServices, { excludeTestServices: true })("the worker of a provider", (it) => {
  it.effect("reports a call that cannot reach it as a network failure", () => reportsWorkerFailure);
});
