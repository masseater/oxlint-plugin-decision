/**
 * Pattern of a provider error saying credit, budget or a spend limit ran out, so the plugin stops
 * calling instead of retrying each file.
 * @hime5 oxlint-plugin-decision.budget.out-of-budget
 */
export const OUT_OF_BUDGET = /^http (?:402|403|429): .*(?:credit|budget|spend limit)/iu;
