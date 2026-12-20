import { createDecisionPlugin } from "@r_masseater/oxlint-plugin-decision";

import { presetRules } from "./index.ts";

/** @hime5 oxlint-plugin-decision-preset.plugin.name */
const NAME = "decision-preset";

export default createDecisionPlugin({ name: NAME, rules: presetRules });
