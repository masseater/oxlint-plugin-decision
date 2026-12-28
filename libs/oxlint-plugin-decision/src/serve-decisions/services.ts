import { layer as fileSystem } from "@effect/platform-node-shared/NodeFileSystem";
import { layer as path } from "@effect/platform-node-shared/NodePath";
import { Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { OtlpSerialization, OtlpTracer } from "effect/observability";

import { appContextsLayer } from "#/providers/index.ts";
import { answerStoreLayer } from "#/saved-answers/index.ts";
import { TOOL_NAME } from "#/tool-name.ts";

import { inFlightLayer } from "./in-flight.ts";

/** @hime5 oxlint-plugin-decision.services.tracing */
const tracing = OtlpTracer.layerFromConfig({
  resource: { serviceName: TOOL_NAME },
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
