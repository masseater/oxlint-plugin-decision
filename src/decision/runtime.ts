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

/**
 * Argument count at which the runtime helpers are called data-first, so Function.dual can tell that
 * call from the curried form.
 * @hime5 oxlint-plugin-decision.runtime.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** Current wall-clock time in epoch milliseconds, used to measure how long provider calls take. */
export const nowMs = (): number => DateTime.toEpochMillis(DateTime.nowUnsafe());

/**
 * Runs an effect synchronously and hands any failure to a fallback, because lint rules run outside
 * an Effect runtime.
 */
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

/** Trimmed value of an environment variable, or nothing when it is unset or blank. */
export const envOf = (name: string): Option.Option<string> =>
  Config.NonEmptyString(name).pipe(
    Config.option,
    runOrElse(() => Option.none()),
    Option.map((value) => Str.trim(value)),
    Option.filter(Str.isNonEmpty),
  );

/**
 * Environment variables a provider needs that are not set, so the plugin can warn instead of
 * failing calls.
 */
export const missingEnvOf = (provider: DecisionProvider): readonly string[] =>
  pipe(
    provider.requiredEnv,
    Arr.filter((name) => Option.isNone(envOf(name))),
  );

/**
 * True when the options ask for failure in CI and the CI variable is set, so a missing provider
 * breaks the run there.
 */
export const failsInCi = (options: ResolvedOptions): boolean =>
  options.ci === "fail" && Option.isSome(envOf("CI"));

/**
 * Reasons already warned about in this process, kept so each warning is printed once per lint run.
 * @hime5 oxlint-plugin-decision.runtime.warned
 */
const warned = new Set<string>();

/** Prints a prefixed warning the first time a reason occurs and ignores repeats. */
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

/** Readable message of an unknown thrown value, taken from an Error or its string form. */
export const messageOf = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
};
