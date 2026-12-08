import {
  Array as Arr,
  Cause,
  DateTime,
  Config,
  Console,
  Effect,
  Exit,
  Option,
  String as Str,
  pipe,
  Function as Fn,
} from "effect";

import { PREFIX } from "./options.ts";
import type { DecisionProvider, ResolvedOptions } from "./types.ts";

/** @hime5 oxlint-plugin-decision.runtime.data-first-arity Argument count at which the runtime helpers are called data-first, so Function.dual can tell that call from the curried form. */
const DATA_FIRST_ARITY = 2;

export const nowMs = (): number => DateTime.toEpochMillis(DateTime.nowUnsafe());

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

export const envOf = (name: string): Option.Option<string> =>
  Config.NonEmptyString(name).pipe(
    Config.option,
    runOrElse(() => Option.none()),
    Option.map((value) => Str.trim(value)),
    Option.filter(Str.isNonEmpty),
  );

export const missingEnvOf = (provider: DecisionProvider): readonly string[] =>
  pipe(
    provider.requiredEnv,
    Arr.filter((name) => Option.isNone(envOf(name))),
  );

export const failsInCi = (options: ResolvedOptions): boolean =>
  options.ci === "fail" && Option.isSome(envOf("CI"));

/** @hime5 oxlint-plugin-decision.runtime.warned Reasons already warned about in this process, kept so each warning is printed once per lint run. */
const warned = new Set<string>();

export const warnOnce: {
  (message: string): (reason: string) => void;
  (reason: string, message: string): void;
} = Fn.dual(DATA_FIRST_ARITY, (reason: string, message: string): void => {
  if (warned.has(reason)) {
    return;
  }
  warned.add(reason);
  Effect.runFork(Console.warn(`${PREFIX}: ${message}`));
});

export const messageOf = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
};
