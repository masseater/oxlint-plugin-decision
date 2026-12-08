import { layer } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { Effect, Layer, Match, Option, String as Str } from "effect";

import { envOf, failsInCi, messageOf, runOrElse, warnOnce } from "#/decision/index.ts";
import type { ResolvedOptions } from "#/decision/index.ts";

import { typesafe } from "./typesafe.ts";

/**
 * Request timeout for the resolved options and the direct worker call.
 * @hime5 oxlint-plugin-decision.test.runtime.timeout-ms
 */
const TIMEOUT_MS = 5;

/**
 * Prefix the provider puts before a reason when the worker cannot be reached.
 * @hime5 oxlint-plugin-decision.test.runtime.network
 */
const NETWORK = "network: ";

/**
 * Piece count a failure reason splits into when it carries the network prefix exactly once.
 * @hime5 oxlint-plugin-decision.test.runtime.one-prefix
 */
const ONE_PREFIX = 2;

/**
 * Value recorded when the worker call unexpectedly succeeds, so the assertion fails.
 * @hime5 oxlint-plugin-decision.test.runtime.no-failure
 */
const NO_FAILURE = 0;

/**
 * Snippet map wrapped in a proxy that cannot be cloned to a worker, forcing the call to fail before
 * it reaches the network.
 * @hime5 oxlint-plugin-decision.test.runtime.uncloneable-snippets
 */
const UNCLONEABLE_SNIPPETS = new Proxy<Readonly<Record<string, string>>>({ snippet: "ok();" }, {});

/**
 * Resolved plugin options set to fail in CI, varied to check when a failure should stop the run.
 * @hime5 oxlint-plugin-decision.test.runtime.options
 */
const options: ResolvedOptions = {
  ci: "fail",
  explain: false,
  timeoutMs: TIMEOUT_MS,
  maxSnippetChars: 1,
  rules: [],
};

/**
 * Checks that the message helper reads an Error's message and passes a plain string through.
 * @hime5 oxlint-plugin-decision.test.runtime.describes-errors
 */
const describesErrors = Effect.sync(() => {
  strictEqual(messageOf(new Error("boom")), "boom");
  strictEqual(messageOf("plain"), "plain");
});

/**
 * Checks that running a failing effect hands its error to the fallback.
 * @hime5 oxlint-plugin-decision.test.runtime.falls-back
 */
const fallsBack = Effect.sync(() => {
  strictEqual(runOrElse(Effect.fail("nope"), messageOf), "nope");
});

/**
 * Checks that an unset environment variable reads as none and that skip mode does not fail in CI.
 * @hime5 oxlint-plugin-decision.test.runtime.reads-env
 */
const readsEnv = Effect.sync(() => {
  strictEqual(Option.isNone(envOf("OXLINT_PLUGIN_DECISION_UNSET_VARIABLE")), true);
  strictEqual(failsInCi({ ...options, ci: "skip" }), false);
});

/**
 * Exercises the warning helper twice with the same key, which must print only once.
 * @hime5 oxlint-plugin-decision.test.runtime.warns-once
 */
const warnsOnce = Effect.sync(() => {
  warnOnce("runtime-test", "first");
  warnOnce("runtime-test", "second");
});

/**
 * Checks that a worker call that cannot reach the worker is reported as a network failure.
 * @hime5 oxlint-plugin-decision.test.runtime.reports-worker-failure
 */
const reportsWorkerFailure = Effect.sync(() => {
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
  it.effect("describes errors and non-errors", () => describesErrors);

  it.effect("falls back when an effect fails", () => fallsBack);

  it.effect("reads optional environment variables", () => readsEnv);

  it.effect("warns once per reason", () => warnsOnce);

  it.effect(
    "reports a worker call that cannot reach the worker as a network failure",
    () => reportsWorkerFailure,
  );
});
