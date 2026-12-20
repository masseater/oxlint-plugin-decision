import { layer } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { reasonOf } from "@r_masseater/quinvaro";
import { Effect, Layer, Match, Option, Record as Rec, String as Str } from "effect";

import { envOf, failsInCi, runOrElse, warnOnce } from "#/decision/index.ts";
import type { ResolvedOptions } from "#/decision/index.ts";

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

/** @hime5 oxlint-plugin-decision.test.runtime.options */
const options: ResolvedOptions = {
  ci: "fail",
  explain: false,
  timeoutMs: TIMEOUT_MS,
  maxSnippetChars: 1,
  rules: [],
};

/** @hime5 oxlint-plugin-decision.test.runtime.falls-back */
const fallsBack = Effect.sync(() => {
  strictEqual(runOrElse(Effect.fail("nope"), reasonOf), "nope");
});

/** @hime5 oxlint-plugin-decision.test.runtime.reads-env */
const readsEnv = Effect.sync(() => {
  strictEqual(Option.isNone(envOf("OXLINT_PLUGIN_DECISION_UNSET_VARIABLE")), true);
  strictEqual(failsInCi({ ...options, ci: "skip" }), false);
});

/** @hime5 oxlint-plugin-decision.test.runtime.warns-once */
const warnsOnce = Effect.sync(() => {
  warnOnce("runtime-test", "first");
  warnOnce("runtime-test", "second");
});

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

layer(Layer.empty)("runtime helpers", (it) => {
  it.effect("falls back when an effect fails", () => fallsBack);

  it.effect("reads optional environment variables", () => readsEnv);

  it.effect("warns once per reason", () => warnsOnce);

  it.effect(
    "reports a worker call that cannot reach the worker as a network failure",
    () => reportsWorkerFailure,
  );
});
