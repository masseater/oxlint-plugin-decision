import { layerDigest } from "@effect/platform-node-shared/NodeCrypto";
import { layer as fileSystem } from "@effect/platform-node-shared/NodeFileSystem";
import { layer as path } from "@effect/platform-node-shared/NodePath";
import { Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { OtlpSerialization, OtlpTracer } from "effect/observability";

/** @hime5 oxlint-plugin-decision.services.tracing Layer that exports the decision server's spans over OTLP as JSON, configured from the environment. */
const tracing = OtlpTracer.layerFromConfig({
  resource: { serviceName: "oxlint-plugin-decision" },
}).pipe(Layer.provide(OtlpSerialization.layerJson), Layer.provide(FetchHttpClient.layer));

/** @hime5 oxlint-plugin-decision.services.worker-services Node layers the decision worker provides to its program: file system, paths, hashing, HTTP client and tracing. @internal */
export const workerServices: [
  typeof fileSystem,
  typeof path,
  typeof layerDigest,
  typeof FetchHttpClient.layer,
  typeof tracing,
] = [fileSystem, path, layerDigest, FetchHttpClient.layer, tracing];
