import type { Plugin } from "@oxlint/plugins";
import { usageMeter } from "@r_masseater/node-repo/usage";

import { judgingRules } from "#/judge-code/index.ts";
import { checkedRules, codeSettings, optionsFrom } from "#/options/index.ts";

/** @hime5 oxlint-plugin-decision.plugin.default-name */
const DEFAULT_NAME = "decision";

type Settings = Parameters<typeof codeSettings>[0];

/** @hime5 oxlint-plugin-decision.plugin.decision-plugin-setup */
interface DecisionPluginSetup extends Settings {
  readonly name?: string;
  readonly rules: Parameters<typeof checkedRules>[0];
}

/** @hime5 oxlint-plugin-decision.plugin.decision-plugin */
interface DecisionPlugin {
  readonly meta: { readonly name: string };
  readonly rules: Readonly<Record<string, object>>;
}

export const createDecisionPlugin = ({
  name = DEFAULT_NAME,
  rules,
  ...written
}: DecisionPluginSetup): DecisionPlugin => {
  const judging = {
    name,
    rules: checkedRules(rules),
    optionsFor: optionsFrom(codeSettings(written)),
  };
  return {
    meta: { name },
    rules: usageMeter(import.meta.url)
      .within(name)
      .rules(judgingRules(judging)),
  } satisfies Plugin;
};
