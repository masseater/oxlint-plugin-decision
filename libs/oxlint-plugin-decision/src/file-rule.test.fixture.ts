/** @hime5 oxlint-plugin-decision.test.file-rule.source */
export const SOURCE =
  "// Context 🐱\nexport function logUser(user) {\n\n\tconsole.log(user.email, user.phone);  \n}\n";

/** @hime5 oxlint-plugin-decision.test.file-rule.log-call */
export const LOG_CALL = "console.log(user.email, user.phone);";

/** @hime5 oxlint-plugin-decision.test.file-rule.rule */
export const FILE_RULE = {
  id: "no-personal-data",
  target: "file",
  letTheModelReadTheWholeFile: true,
  question: "Does this file log personal data?",
  location: { question: "Select the call that logs personal data.", cutoffOffset: -0.1 },
} as const;

/** @hime5 oxlint-plugin-decision.test.file-rule.setup */
export const FILE_RULE_SETUP = {
  ci: "fail",
  rules: [FILE_RULE],
} as const;
