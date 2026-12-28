import { reasonOf, toJson } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Cause,
  Config,
  ConfigProvider,
  Duration,
  Effect,
  Layer,
  Logger,
  Option,
  Predicate,
  pipe,
} from "effect";
import { UrlParams } from "effect/http";
import { OtlpExporter, OtlpSerialization, OtlpTracer } from "effect/observability";

import { TOOL_NAME } from "#/tool-name.ts";
import { Troubles } from "#/troubles.ts";

/** @hime5 oxlint-plugin-decision.tracing.time-to-send-ms */
const TIME_TO_SEND_MS = 3500;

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

/** @hime5 oxlint-plugin-decision.tracing.time-to-send */
const timeToSend = Config.Int("OTEL_EXPORTER_OTLP_TRACES_TIMEOUT").pipe(
  Config.orElse(() => Config.Int("OTEL_EXPORTER_OTLP_TIMEOUT")),
  Config.orElse(() => Config.Int("OTEL_BSP_EXPORT_TIMEOUT")),
  Config.withDefault(TIME_TO_SEND_MS),
  Config.map(Duration.millis),
);

/** @hime5 oxlint-plugin-decision.tracing.send-the-rest */
const sendTheRest = Layer.effectDiscard(
  Effect.gen(function* sendTheRest() {
    const { flush } = yield* OtlpExporter.Flusher;
    const { add } = yield* Troubles;
    const time = yield* timeToSend;
    yield* Effect.addFinalizer(() =>
      flush.pipe(
        Effect.interruptible,
        Effect.timeoutOption(time),
        Effect.flatMap(
          Option.match({
            onNone: () => add(`the traces are not sent: no answer within ${Duration.format(time)}`),
            onSome: () => Effect.void,
          }),
        ),
      ),
    );
  }),
);

/** @hime5 oxlint-plugin-decision.tracing.no-second-wait */
const noSecondWait = ConfigProvider.layerAdd(
  ConfigProvider.fromUnknown({ OTEL_EXPORTER_OTLP_TRACES_TIMEOUT: 0 }),
  { asPrimary: true },
);

/** @hime5 oxlint-plugin-decision.tracing.no-query-values */
const noQueryValues = Layer.succeed(UrlParams.CurrentRedactedNames, [/.*/u]);

/** @hime5 oxlint-plugin-decision.tracing.exporter */
const exporter = OtlpTracer.layerFromConfig({ resource: { serviceName: TOOL_NAME } }).pipe(
  Layer.provide([OtlpSerialization.layerJson, noQueryValues, noSecondWait, warningsToTroubles]),
);

/**
 * @hime5 oxlint-plugin-decision.tracing.tracing
 * @internal
 */
export const tracing = sendTheRest.pipe(
  Layer.provideMerge(exporter),
  Layer.catchCause((cause) =>
    Troubles.pipe(
      Effect.flatMap(({ add }) =>
        add(`the traces are not sent: ${cause.pipe(Cause.squash, reasonOf)}`),
      ),
      Layer.effectDiscard,
    ),
  ),
);
