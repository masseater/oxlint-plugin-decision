import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Struct, pipe } from "effect";

import { modelRefOf } from "#/providers/index.ts";
import type { ModelRef } from "#/providers/index.ts";

import { cutoffOf } from "./cutoff.ts";
import { ruleOptionsIn } from "./rule-options.ts";
import { DEFAULT_TARGET, MATCH_ONLY } from "./rule.ts";
import type { DecisionRule } from "./rule.ts";
import { settingsIn } from "./settings.ts";
import type { Settings } from "./settings.ts";

/** @hime5 oxlint-plugin-decision.resolved-options.resolved-location */
interface ResolvedLocation {
  readonly question: string;
  readonly cutoff: number;
}

/** @hime5 oxlint-plugin-decision.resolved-options.resolved-rule */
interface ResolvedRule extends Pick<DecisionRule, "id" | "message" | "question" | "select"> {
  readonly target: NonNullable<DecisionRule["target"]>;
  readonly context: NonNullable<DecisionRule["context"]>;
  readonly cutoff: number;
  readonly location: Option.Option<ResolvedLocation>;
  readonly models: readonly ModelRef[];
}

/** @hime5 oxlint-plugin-decision.resolved-options.resolved-options */
interface ResolvedOptions extends Required<Omit<Settings, "model">> {
  readonly ruleFor: (rule: DecisionRule, ruleOptions?: unknown) => ResolvedRule;
}

type ModelSpec = NonNullable<Settings["model"]>;

const modelRefsOf = (spec: ModelSpec): readonly ModelRef[] =>
  pipe(Arr.dedupe(Arr.ensure(spec)), Arr.map(modelRefOf), Arr.getSomes);

const resolvedRule = (rule: DecisionRule, model: ModelSpec): ResolvedRule => ({
  ...Struct.omit(rule, ["cutoffOffset", "env", "letTheModelReadTheWholeFile", "model"]),
  target: rule.target ?? DEFAULT_TARGET,
  context: rule.context ?? MATCH_ONLY,
  cutoff: cutoffOf(rule.cutoffOffset),
  location: Option.map(
    Option.fromUndefinedOr(rule.location),
    ({ question, cutoffOffset }): ResolvedLocation => ({
      question,
      cutoff: cutoffOf(cutoffOffset),
    }),
  ),
  models: modelRefsOf(model),
});

const resolvedOptions = ({ model, ...shared }: Required<Settings>): ResolvedOptions => {
  const known = new Map<string, ResolvedRule>();
  return {
    ...shared,
    ruleFor: (rule, ruleOptions): ResolvedRule =>
      known.getOrInsertComputed(toJson([rule.id, ruleOptions]), () => {
        const { model: own = rule.model ?? model } = ruleOptionsIn(ruleOptions, rule.id);
        return resolvedRule(rule, own);
      }),
  };
};

export const optionsFrom = (
  fromCode: Required<Settings>,
): ((settings: unknown) => ResolvedOptions) => {
  const known = new Map<string, ResolvedOptions>();
  return (settings) =>
    known.getOrInsertComputed(toJson([settings]), () =>
      resolvedOptions({ ...fromCode, ...settingsIn(settings, "settings") }),
    );
};
