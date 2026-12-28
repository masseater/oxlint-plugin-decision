import { deepStrictEqual } from "node:assert/strict";

import { describe, it } from "@effect/vitest";
import { ConfigProvider, Duration, Effect, Exit, Layer, Predicate, Scope, pipe } from "effect";
import { HttpClient } from "effect/http";
import { TestClock } from "effect/testing";

import { Troubles, troublesLayer } from "#/troubles.ts";

import { tracing } from "./tracing.ts";

/** @hime5 oxlint-plugin-decision.test.tracing.allowed */
const ALLOWED = "1000";

/** @hime5 oxlint-plugin-decision.test.tracing.environment */
const ENVIRONMENT = ConfigProvider.layer(
  ConfigProvider.fromUnknown({
    OTEL_TRACES_EXPORTER: "otlp",
    OTEL_EXPORTER_OTLP_ENDPOINT: "http://127.0.0.1:4318",
    OTEL_EXPORTER_OTLP_TIMEOUT: ALLOWED,
  }),
);

/** @hime5 oxlint-plugin-decision.test.tracing.silent-collector */
const SILENT_COLLECTOR = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make(() => Effect.never),
);

const waitsOnce = Effect.fn(function* test() {
  const scope = yield* Scope.make();
  const services = yield* pipe(
    tracing,
    Layer.provideMerge(troublesLayer),
    Layer.provide([ENVIRONMENT, SILENT_COLLECTOR]),
    Layer.buildWithScope(scope),
  );
  yield* Effect.void.pipe(Effect.withSpan("asking"), Effect.provide(services));
  const closing = yield* Scope.close(scope, Exit.void).pipe(Effect.forkDetach);
  yield* TestClock.adjust(Duration.millis(Number(ALLOWED)));
  const { take } = yield* Troubles.pipe(Effect.provide(services));
  deepStrictEqual(
    { ended: Predicate.isNotUndefined(closing.pollUnsafe()), troubles: yield* take },
    { ended: true, troubles: ["the traces are not sent: no answer within 1s"] },
  );
});

describe("the end of a run", () => {
  it.effect("waits only once for a collector that never answers", waitsOnce);
});
