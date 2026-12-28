import { Array as Arr, Config, Option, Schema, String as Str, pipe } from "effect";

import { warnOnce } from "#/notices.ts";
import { OUTSIDE_CI } from "#/options/index.ts";
import { runOrElse } from "#/run-or-else.ts";

import type { ResolvedOptions } from "./match.ts";

/** @hime5 oxlint-plugin-decision.environment.off-word */
const OffWord = Schema.Enum({ off: "off", no: "no", false: "false", zero: "0" } as const);

/** @hime5 oxlint-plugin-decision.environment.switch-env */
const SWITCH_ENV = "OXLINT_PLUGIN_DECISION";

/** @hime5 oxlint-plugin-decision.environment.ci-env */
const CI_ENV = "CI";

const isLowerOffWord = Schema.is(OffWord);

export const isOffWord = (word: string): boolean => isLowerOffWord(Str.toLowerCase(word));

export const envOf = (name: string): Option.Option<string> =>
  Config.NonEmptyString(name).pipe(
    Config.option,
    runOrElse(() => Option.none()),
    Option.map(Str.trim),
    Option.filter(Str.isNonEmpty),
  );

export const unsetEnvOf = (names: readonly string[]): readonly string[] =>
  pipe(
    names,
    Arr.filter((name) => Option.isNone(envOf(name))),
  );

export const isSwitchedOff = (): boolean => {
  const isOff = Option.contains(envOf(SWITCH_ENV), OffWord.enums.off);
  if (isOff) {
    warnOnce(
      "switched-off",
      `${SWITCH_ENV} is ${OffWord.enums.off}, so no decision model is asked.`,
    );
  }
  return isOff;
};

export type AskingPolicy = Exclude<ResolvedOptions["ci"], "off">;

export const policyFor = (ci: ResolvedOptions["ci"]): ResolvedOptions["ci"] => {
  if (Option.exists(envOf(CI_ENV), (value) => !isOffWord(value))) {
    return ci;
  }
  return OUTSIDE_CI;
};
