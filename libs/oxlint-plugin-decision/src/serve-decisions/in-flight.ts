import { Context, Effect, Fiber, Layer } from "effect";

import type { sendRequest } from "#/providers/index.ts";
import { AnswerStore } from "#/saved-answers/index.ts";

/**
 * @hime5 oxlint-plugin-decision.in-flight.send-services
 * @internal
 */
export type SendServices = AnswerStore | Effect.Services<ReturnType<typeof sendRequest>>;

/** @internal */
export class InFlight extends Context.Service<
  InFlight,
  {
    readonly start: <Value, Failure>(
      sending: Effect.Effect<Value, Failure, SendServices>,
    ) => Effect.Effect<Value, Failure, SendServices>;
  }
>()("@r_masseater/oxlint-plugin-decision/serve-decisions/in-flight/InFlight") {}

/** @hime5 oxlint-plugin-decision.in-flight.in-flight-layer */
export const inFlightLayer = Layer.effect(
  InFlight,
  Effect.gen(function* make() {
    yield* AnswerStore;
    const scope = yield* Effect.scope;
    const start = <Value, Failure>(
      sending: Effect.Effect<Value, Failure, SendServices>,
    ): Effect.Effect<Value, Failure, SendServices> =>
      Effect.exit(sending).pipe(Effect.forkIn(scope), Effect.flatMap(Fiber.join), Effect.flatten);
    return { start };
  }),
);
