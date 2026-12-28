import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Struct, pipe } from "effect";

import { modelRefOf } from "#/providers/index.ts";
import type { ModelRef } from "#/providers/index.ts";

import { cutoffOf } from "./cutoff.ts";
import { ruleOptionsIn } from "./rule-options.ts";
import type { CheckedRule } from "./rule.ts";
import { codeSettings, settingsIn } from "./settings.ts";
import type { Settings } from "./settings.ts";

/** @hime5 oxlint-plugin-decision.resolved-options.location-question */
interface LocationQuestion {
  readonly question: string;
  readonly cutoff: number;
}

/** @hime5 oxlint-plugin-decision.resolved-options.resolved-rule */
interface ResolvedRule extends Pick<
  CheckedRule,
  "context" | "id" | "message" | "question" | "select" | "target"
> {
  readonly cutoff: number;
  readonly locationQuestion: Option.Option<LocationQuestion>;
  readonly models: readonly ModelRef[];
}

/** @hime5 oxlint-plugin-decision.resolved-options.resolved-options */
interface ResolvedOptions extends Required<Omit<Settings, "model">> {
  readonly ruleFor: (rule: CheckedRule, ruleOptions?: unknown) => ResolvedRule;
}

type ModelSpec = NonNullable<Settings["model"]>;

const modelRefsOf = (spec: ModelSpec): readonly ModelRef[] =>
  pipe(Arr.dedupe(Arr.ensure(spec)), Arr.map(modelRefOf), Arr.getSomes);

const resolvedRule = (rule: CheckedRule, model: ModelSpec): ResolvedRule => ({
  ...Struct.omit(rule, ["cutoffOffset", "env", "letTheModelReadTheWholeFile", "location", "model"]),
  cutoff: cutoffOf(rule.cutoffOffset),
  locationQuestion: Option.map(
    Option.fromUndefinedOr(rule.location),
    ({ question, cutoffOffset }): LocationQuestion => ({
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

export const optionsFrom = (written: Settings): ((settings: unknown) => ResolvedOptions) => {
  const fromCode = codeSettings(written);
  const known = new Map<string, ResolvedOptions>();
  return (settings) =>
    known.getOrInsertComputed(toJson([settings]), () =>
      resolvedOptions({ ...fromCode, ...settingsIn(settings, "settings") }),
    );
};
