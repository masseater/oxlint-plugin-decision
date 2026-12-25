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
import { CiBehaviorSchema } from "./schema.ts";
import type { DecisionProvider, ResolvedOptions } from "./types.ts";

/** @hime5 oxlint-plugin-decision.runtime.data-first-arity */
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

/** @hime5 oxlint-plugin-decision.runtime.switch-env */
export const SWITCH_ENV = "OXLINT_PLUGIN_DECISION";

/** @hime5 oxlint-plugin-decision.runtime.switched-off-value */
const SWITCHED_OFF = "off";

export const isSwitchedOff = (): boolean =>
  Option.exists(envOf(SWITCH_ENV), (value) => value === SWITCHED_OFF);

/** @hime5 oxlint-plugin-decision.runtime.switched-off */
export const SWITCHED_OFF_NOTICE = `${SWITCH_ENV} is ${SWITCHED_OFF}, so no decision model is asked.`;

/** @hime5 oxlint-plugin-decision.runtime.off-values */
const OFF_VALUES: ReadonlySet<string> = new Set(["0", "false", "off", "no"]);

export const isOffValue = (value: string): boolean => OFF_VALUES.has(Str.toLowerCase(value));

export const unsetEnvOf = (names: readonly string[]): readonly string[] =>
  pipe(
    names,
    Arr.filter((name) => Option.isNone(envOf(name))),
  );

const inCi = (): boolean => Option.exists(envOf("CI"), (value) => !isOffValue(value));

export const failsInCi = (options: Pick<ResolvedOptions, "ci">): boolean =>
  options.ci === CiBehaviorSchema.enums.fail && inCi();

export const offInCi = (options: Pick<ResolvedOptions, "ci">): boolean =>
  options.ci === CiBehaviorSchema.enums.off && inCi();

/** @hime5 oxlint-plugin-decision.runtime.off-in-ci */
export const OFF_IN_CI =
  'CI is set, so no decision model is asked. Set ci to "fail" or "skip" to run the rules in CI.';

/** @hime5 oxlint-plugin-decision.runtime.warned */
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
