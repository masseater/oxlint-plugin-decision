import { Config, Effect, Option, Schema, String as Str } from "effect";

import { warnOnce } from "#/notices.ts";
import { CI_BEHAVIOR } from "#/options/index.ts";

import type { ResolvedOptions } from "./match.ts";

/** @hime5 oxlint-plugin-decision.environment.off-word */
const OffWord = Schema.Enum({ off: "off", no: "no", false: "false", zero: "0" } as const);

/** @hime5 oxlint-plugin-decision.environment.switch-env */
const SWITCH_ENV = "OXLINT_PLUGIN_DECISION";

/** @hime5 oxlint-plugin-decision.environment.ci-env */
const CI_ENV = "CI";

const isLowerOffWord = Schema.is(OffWord);

export const isOffWord = (word: string): boolean => isLowerOffWord(Str.toLowerCase(word));

export const envOf = (name: string): Effect.Effect<Option.Option<string>> =>
  Config.String(name).pipe(
    Config.option,
    Effect.orDie,
    Effect.map((value) => value.pipe(Option.map(Str.trim), Option.filter(Str.isNonEmpty))),
  );

export const unsetEnvOf = (names: readonly string[]): Effect.Effect<readonly string[]> =>
  Effect.filter(names, (name) => Effect.map(envOf(name), Option.isNone), { concurrency: 1 });

/** @hime5 oxlint-plugin-decision.environment.is-switched-off */
export const isSwitchedOff = Effect.map(envOf(SWITCH_ENV), Option.exists(isOffWord));

/** @hime5 oxlint-plugin-decision.environment.warn-switched-off */
export const warnSwitchedOff = warnOnce(
  "switched-off",
  `${SWITCH_ENV} is ${OffWord.enums.off}, so no decision model is asked.`,
);

export type AskingPolicy = Exclude<ResolvedOptions["ci"], "off">;

export const policyFor = Effect.fn(function* policyFor(ci: ResolvedOptions["ci"]) {
  const value = yield* envOf(CI_ENV);
  if (Option.exists(value, (word) => !isOffWord(word))) {
    return ci;
  }
  return CI_BEHAVIOR.skip;
});
