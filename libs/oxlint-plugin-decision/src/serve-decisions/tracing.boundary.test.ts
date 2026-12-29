import { deepStrictEqual } from "node:assert/strict";

import { describe, it } from "@effect/vitest";
import { ConfigProvider, Duration, Effect, Exit, Layer, Predicate, Scope, pipe } from "effect";
import { HttpClient } from "effect/http";
import { TestClock } from "effect/testing";

import { Troubles, troublesLayer } from "#/troubles.ts";

import { tracing } from "./tracing.ts";

/** @hime5 oxlint-plugin-decision.test.tracing.waits */
const WAITS = [
  { env: { OTEL_EXPORTER_OTLP_TIMEOUT: "1000" }, waitMs: 1000, said: "1s" },
  { env: { OTEL_EXPORTER_OTLP_TRACES_TIMEOUT: "1000" }, waitMs: 1000, said: "1s" },
  { env: { OTEL_BSP_EXPORT_TIMEOUT: "1000" }, waitMs: 1000, said: "1s" },
  { env: {}, waitMs: 3500, said: "3s 500ms" },
] as const;

const environmentWith = (env: (typeof WAITS)[number]["env"]): Layer.Layer<never> =>
  ConfigProvider.layer(
    ConfigProvider.fromUnknown({
      OTEL_TRACES_EXPORTER: "otlp",
      OTEL_EXPORTER_OTLP_ENDPOINT: "http://127.0.0.1:4318",
      ...env,
    }),
  );

/** @hime5 oxlint-plugin-decision.test.tracing.silent-collector */
const SILENT_COLLECTOR = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make(() => Effect.never),
);

const waitsOnce = Effect.fn(function* test({ env, waitMs, said }: (typeof WAITS)[number]) {
  const scope = yield* Scope.make();
  const services = yield* pipe(
    tracing,
    Layer.provideMerge(troublesLayer),
    Layer.provide([environmentWith(env), SILENT_COLLECTOR]),
    Layer.buildWithScope(scope),
  );
  yield* Effect.void.pipe(Effect.withSpan("asking"), Effect.provide(services));
  const closing = yield* Scope.close(scope, Exit.void).pipe(Effect.forkDetach);
  yield* TestClock.adjust(Duration.millis(waitMs));
  const { take } = yield* Troubles.pipe(Effect.provide(services));
  deepStrictEqual(
    { ended: Predicate.isNotUndefined(closing.pollUnsafe()), troubles: yield* take },
    { ended: true, troubles: [`the traces are not sent: no answer within ${said}`] },
  );
});

describe("the end of a run", () => {
  it.effect.each(WAITS)(
    "waits only once, for $said with $env, when the collector never answers",
    waitsOnce,
  );
});
