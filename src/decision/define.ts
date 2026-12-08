import type { DecisionRule } from "./types.ts";

/**
 * Identity helper that keeps a rule's literal types when it is written, so config files get
 * checking and completion.
 */
export const defineDecisionRule = <const Rule extends DecisionRule>(rule: Rule): Rule => rule;
