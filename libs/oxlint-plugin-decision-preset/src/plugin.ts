import { createDecisionPlugin } from "@r_masseater/oxlint-plugin-decision";

import { presetRules } from "./oxlint-plugin-decision-preset.ts";

/** @hime5 oxlint-plugin-decision-preset.plugin.name */
const NAME = "decision-preset";

/** @hime5 oxlint-plugin-decision-preset.plugin.plugin */
const plugin: ReturnType<typeof createDecisionPlugin> = createDecisionPlugin({
  name: NAME,
  rules: presetRules,
});

export default plugin;
