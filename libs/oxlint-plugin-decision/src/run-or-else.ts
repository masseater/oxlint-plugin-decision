import { Cause, Effect, Exit, Function as Fn } from "effect";

/** @hime5 oxlint-plugin-decision.run-or-else.data-first-arity */
const DATA_FIRST_ARITY = 2;

export const runOrElse: {
  <Value>(
    fallback: (error: unknown) => Value,
  ): <Failure>(effect: Effect.Effect<Value, Failure>) => Value;
  <Value, Failure>(
    effect: Effect.Effect<Value, Failure>,
    fallback: (error: unknown) => Value,
  ): Value;
} = Fn.dual(
  DATA_FIRST_ARITY,
  <Value, Failure>(
    effect: Effect.Effect<Value, Failure>,
    fallback: (error: unknown) => Value,
  ): Value =>
    effect.pipe(
      Effect.runSyncExit,
      Exit.match({
        onSuccess: (value) => value,
        onFailure: (cause) => fallback(Cause.squash(cause)),
      }),
    ),
);
