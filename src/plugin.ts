import type { Plugin, RuleMeta } from "@oxlint/plugins";
import { toJson } from "@r_masseater/node-repo/text";
import { usageMeter } from "@r_masseater/node-repo/usage-meter";
import { Array as Arr, Record as Rec, Struct, pipe } from "effect";

import { PREFIX, checkRules, resolveOptions } from "#/decision/index.ts";
import type {
  DecisionOptions,
  DecisionPlugin,
  DecisionPluginSetup,
  DecisionProvider,
  DecisionRule,
  ResolvedOptions,
  ResolvedRule,
} from "#/decision/index.ts";
import { RULE_OPTIONS_SCHEMA, overrideRule, sharedFile, visitorFor } from "#/judge-code/index.ts";

import { decisionProviders } from "./providers.ts";

/**
 * Plugin name used in rule ids and settings when the setup gives none.
 * @hime5 oxlint-plugin-decision.plugin.default-name
 */
const DEFAULT_NAME = "decision";

/** Rule metadata oxlint shows for a decision rule, with its question and messages. */
const metaOf = (rule: DecisionRule): RuleMeta => ({
  type: "problem",
  docs: { description: rule.question },
  schema: RULE_OPTIONS_SCHEMA,
  messages: {
    yes: "[{{id}}] {{model}} answered {{answer}} ({{score}} >= {{cutoff}}): {{question}}",
    unlocated: `${PREFIX}: {{reason}} while refining the location of [{{id}}]; the finding is reported at the file level`,
  },
});

/** Plugin-wide options of a setup, without its name and rules. */
const optionsOf = (setup: DecisionPluginSetup): DecisionOptions =>
  Struct.omit(setup, ["name", "rules"]);

/** Turns the settings read from a lint config into resolved options. */
type Resolve = (settings: unknown) => ResolvedOptions;

/** Caches resolved options per settings value so each config is resolved once. */
const memoized = (resolve: Resolve): Resolve => {
  const resolved = new Map<string, ResolvedOptions>();
  return (settings) => {
    const key = toJson([settings]);
    return resolved.getOrInsertComputed(key, () => resolve(settings));
  };
};

/** Caches a rule with its per-rule overrides applied, per rule and options value. */
const memoizedRules = (
  providers: Readonly<Record<string, DecisionProvider>>,
): ((rule: ResolvedRule, options: unknown) => ResolvedRule) => {
  const resolved = new WeakMap<ResolvedRule, Map<string, ResolvedRule>>();
  return (rule, options) => {
    const known = resolved.getOrInsertComputed(rule, () => new Map<string, ResolvedRule>());
    const key = toJson([options]);
    return known.getOrInsertComputed(key, () => overrideRule(rule, options, providers));
  };
};

/** Builds an oxlint plugin whose rules ask a model the questions of the given decision rules. */
export const createDecisionPlugin = (setup: DecisionPluginSetup): DecisionPlugin => {
  const name = setup.name ?? DEFAULT_NAME;
  const rules = checkRules(setup.rules);
  const options = optionsOf(setup);
  const resolve = memoized((settings) =>
    resolveOptions({ options, settings }, rules, decisionProviders),
  );
  resolve({});
  const shared = sharedFile(
    (settings) => resolve(settings[name]),
    memoizedRules(decisionProviders),
  );

  const created = Rec.fromEntries(
    pipe(
      rules,
      Arr.map((rule) => [rule.id, { meta: metaOf(rule), createOnce: visitorFor(shared, rule) }]),
    ),
  );
  return {
    meta: { name },
    rules: usageMeter(import.meta.url)
      .within(name)
      .rules(created),
  } satisfies Plugin;
};
