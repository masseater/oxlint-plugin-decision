/** @hime5 oxlint-plugin-decision.test.call-rule */
export const CALL_RULE = {
  id: "any-call",
  target: "call",
  question: "Does this call write personal data to a log?",
  cutoffOffset: -0.1,
} as const;
