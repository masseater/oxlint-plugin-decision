import { reasonOf } from "@r_masseater/quinvaro";
import { Cause, Effect, Layer } from "effect";
import { OtlpSerialization, OtlpTracer } from "effect/observability";

import { TOOL_NAME } from "#/tool-name.ts";
import { Troubles } from "#/troubles.ts";

/**
 * @hime5 oxlint-plugin-decision.tracing.tracing
 * @internal
 */
export const tracing = OtlpTracer.layerFromConfig({
  resource: { serviceName: TOOL_NAME },
}).pipe(
  Layer.provide(OtlpSerialization.layerJson),
  Layer.catchCause((cause) =>
    Troubles.pipe(
      Effect.flatMap(({ add }) =>
        add(`the traces are not sent: ${cause.pipe(Cause.squash, reasonOf)}`),
      ),
      Layer.effectDiscard,
    ),
  ),
);
