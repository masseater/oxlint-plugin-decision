import { Cause, Effect, Exit } from "effect";

export const runOrElse =
  <Value>(fallback: (error: unknown) => Value) =>
  <Failure>(effect: Effect.Effect<Value, Failure>): Value =>
    effect.pipe(
      Effect.runSyncExit,
      Exit.match({
        onSuccess: (value) => value,
        onFailure: (cause) => fallback(Cause.squash(cause)),
      }),
    );
