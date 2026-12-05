import {
  Array as Arr,
  Cause,
  DateTime,
  Config,
  Console,
  Effect,
  Exit,
  Option,
  Schema,
  String as Str,
  pipe,
  Function as Fn,
} from "effect";

import { PREFIX } from "./options.ts";
import type { DecisionProvider, ResolvedOptions } from "./types.ts";

const DATA_FIRST_ARITY = 2;

const encodeJson = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

export const toJson = (value: unknown): string =>
  Option.getOrElse(encodeJson(value), () => String(value));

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

export const envNameOf: {
  (name: string): (env: Readonly<Record<string, string>>) => string;
  (env: Readonly<Record<string, string>>, name: string): string;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (env: Readonly<Record<string, string>>, name: string): string => env[name] ?? name,
);

export const missingEnvOf: {
  (provider: DecisionProvider): (env: Readonly<Record<string, string>>) => readonly string[];
  (env: Readonly<Record<string, string>>, provider: DecisionProvider): readonly string[];
} = Fn.dual(
  DATA_FIRST_ARITY,
  (env: Readonly<Record<string, string>>, provider: DecisionProvider): readonly string[] =>
    pipe(
      provider.requiredEnv,
      Arr.map((name) => envNameOf(env, name)),
      Arr.filter((name) => Option.isNone(envOf(name))),
    ),
);

export const failsInCi = (options: ResolvedOptions): boolean =>
  options.ci === "fail" && Option.isSome(envOf("CI"));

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

export const captured: {
  (name: string): (match: Option.Option<RegExpMatchArray>) => Option.Option<string>;
  (match: Option.Option<RegExpMatchArray>, name: string): Option.Option<string>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (match: Option.Option<RegExpMatchArray>, name: string): Option.Option<string> =>
    match.pipe(
      Option.flatMap((found) => Option.fromNullishOr(found.groups)),
      Option.flatMap((groups) => Option.fromNullishOr(groups[name])),
    ),
);
