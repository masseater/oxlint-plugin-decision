import { reasonOf, toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Cause, Effect, Layer, Logger, Predicate, pipe } from "effect";
import { OtlpSerialization, OtlpTracer } from "effect/observability";

import { TOOL_NAME } from "#/tool-name.ts";
import { Troubles } from "#/troubles.ts";

const textOf = (part: unknown): string => {
  if (Cause.isCause(part)) {
    return part.pipe(Cause.squash, reasonOf);
  }
  if (Predicate.isString(part)) {
    return part;
  }
  return toJson(part);
};

/** @hime5 oxlint-plugin-decision.tracing.warnings-to-troubles */
const warningsToTroubles = Logger.layer([
  Troubles.pipe(
    Effect.map(({ add }) =>
      Logger.make(({ message, cause }) => {
        const causes = pipe(
          [cause],
          Arr.filter(({ reasons }) => Arr.isReadonlyArrayNonEmpty(reasons)),
        );
        const text = pipe([...Arr.ensure(message), ...causes], Arr.map(textOf), Arr.join(": "));
        Effect.runFork(add(`trouble with the traces: ${text}`));
      }),
    ),
  ),
]);

/**
 * @hime5 oxlint-plugin-decision.tracing.tracing
 * @internal
 */
export const tracing = OtlpTracer.layerFromConfig({
  resource: { serviceName: TOOL_NAME },
}).pipe(
  Layer.provide([OtlpSerialization.layerJson, warningsToTroubles]),
  Layer.catchCause((cause) =>
    Troubles.pipe(
      Effect.flatMap(({ add }) =>
        add(`the traces are not sent: ${cause.pipe(Cause.squash, reasonOf)}`),
      ),
      Layer.effectDiscard,
    ),
  ),
);
