import { layer as fileSystem } from "@effect/platform-node-shared/NodeFileSystem";
import { layer as path } from "@effect/platform-node-shared/NodePath";
import { Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { OtlpSerialization, OtlpTracer } from "effect/observability";

import { answerStoreLayer } from "./answer-store.ts";
import { appContextsLayer } from "./app-context.ts";
import { inFlightLayer } from "./in-flight.ts";

/** @hime5 oxlint-plugin-decision.services.tracing */
const tracing = OtlpTracer.layerFromConfig({
  resource: { serviceName: "oxlint-plugin-decision" },
}).pipe(Layer.provide(OtlpSerialization.layerJson));

/**
 * @hime5 oxlint-plugin-decision.services.worker-services
 * @internal
 */
export const workerServices = inFlightLayer.pipe(
  Layer.provideMerge(Layer.mergeAll(answerStoreLayer, appContextsLayer, tracing)),
  Layer.provideMerge(FetchHttpClient.layer),
  Layer.provide([fileSystem, path]),
);
