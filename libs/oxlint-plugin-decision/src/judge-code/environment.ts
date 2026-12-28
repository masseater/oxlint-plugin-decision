import { Array as Arr, Config, Option, Schema, String as Str, pipe } from "effect";

import { warnOnce } from "#/notices.ts";
import { runOrElse } from "#/run-or-else.ts";

import type { ResolvedOptions } from "./match.ts";

/** @hime5 oxlint-plugin-decision.environment.off-word */
const OffWord = Schema.Enum({ off: "off", no: "no", false: "false", zero: "0" } as const);

/** @hime5 oxlint-plugin-decision.environment.switch-env */
const SWITCH_ENV = "OXLINT_PLUGIN_DECISION";

/** @hime5 oxlint-plugin-decision.environment.ci-env */
const CI_ENV = "CI";

/** @hime5 oxlint-plugin-decision.environment.run-policy */
interface RunPolicy {
  readonly asks: boolean;
  readonly fails: boolean;
}

/** @hime5 oxlint-plugin-decision.environment.outside-ci */
const OUTSIDE_CI: RunPolicy = { asks: true, fails: false };

/** @hime5 oxlint-plugin-decision.environment.in-ci */
const IN_CI: Readonly<Record<ResolvedOptions["ci"], RunPolicy>> = {
  off: { asks: false, fails: false },
  skip: { asks: true, fails: false },
  fail: { asks: true, fails: true },
};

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

export const policyFor = (ci: ResolvedOptions["ci"]): RunPolicy =>
  Option.match(envOf(CI_ENV), {
    onNone: () => OUTSIDE_CI,
    onSome: (value) => {
      if (isOffWord(value)) {
        return OUTSIDE_CI;
      }
      return IN_CI[ci];
    },
  });
