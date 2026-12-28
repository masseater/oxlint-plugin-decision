import { layer as childProcesses } from "@effect/platform-node-shared/NodeChildProcessSpawner";
import { layer as fileSystem } from "@effect/platform-node-shared/NodeFileSystem";
import { layer as path } from "@effect/platform-node-shared/NodePath";
import { Layer } from "effect";
import { FetchHttpClient } from "effect/http";

import { callersLayer } from "#/providers/index.ts";
import { answerStoreLayer } from "#/saved-answers/index.ts";
import { troublesLayer } from "#/troubles.ts";

import { inFlightLayer } from "./in-flight.ts";
import { tracing } from "./tracing.ts";

/**
 * @hime5 oxlint-plugin-decision.services.worker-services
 * @internal
 */
export const workerServices = inFlightLayer.pipe(
  Layer.provideMerge(Layer.mergeAll(answerStoreLayer, callersLayer)),
  Layer.provideMerge(tracing),
  Layer.provideMerge(Layer.mergeAll(FetchHttpClient.layer, troublesLayer)),
  Layer.provide(childProcesses),
  Layer.provide([fileSystem, path]),
);
