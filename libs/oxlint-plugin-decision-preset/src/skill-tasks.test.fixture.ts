/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.plugin-entry */
export const PLUGIN_ENTRY = "@r_masseater/oxlint-plugin-decision-preset/plugin";

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.wanted-rules */
export const WANTED_RULES = [
  "decision-preset/exclusive-status",
  "decision-preset/unnecessary-use-effect",
];

/** @hime5 oxlint-plugin-decision-preset.test.skill-tasks.solution */
export const SOLUTION = {
  jsPlugins: [PLUGIN_ENTRY],
  rules: {
    "decision-preset/exclusive-status": "error",
    "decision-preset/unnecessary-use-effect": "warn",
  },
};
