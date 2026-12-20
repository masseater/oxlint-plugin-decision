/** @hime5 oxlint-plugin-decision.test.skill-tasks.fixture.package-name */
export const PACKAGE_NAME = '"@r_masseater/oxlint-plugin-decision"';

/** @hime5 oxlint-plugin-decision.test.skill-tasks.fixture.fail-source */
export const FAIL_SOURCE = `export async function loadUser(db, id) {
  const user = await db.users.find(id);
  console.log("loaded", user.email, user.phone);
  return user;
}
`;

/** @hime5 oxlint-plugin-decision.test.skill-tasks.fixture.pass-source */
export const PASS_SOURCE = `export async function notify(mailer, id) {
  console.log("notified", { userId: id });
  await mailer.send(id);
}
`;

/** @hime5 oxlint-plugin-decision.test.skill-tasks.fixture.ci-plugin */
export const CI_PLUGIN = `import { createDecisionPlugin, defineDecisionRule } from "@r_masseater/oxlint-plugin-decision";

export default createDecisionPlugin({
  name: "team",
  model: "typesafe/jev-latest",
  ci: "fail",
  rules: [
    defineDecisionRule({
      id: "no-pii-in-logs",
      target: "call",
      question:
        "Does this call write personal data, such as an email or phone number, to a log or console?",
      cutoffOffset: -0.1,
    }),
  ],
});
`;

/** @hime5 oxlint-plugin-decision.test.skill-tasks.fixture.default-ci-plugin */
export const DEFAULT_CI_PLUGIN = `import { createDecisionPlugin, defineDecisionRule } from "@r_masseater/oxlint-plugin-decision";

export default createDecisionPlugin({
  name: "team",
  model: "typesafe/jev-latest",
  rules: [
    defineDecisionRule({
      id: "no-pii-in-logs",
      target: "call",
      question:
        "Does this call write personal data, such as an email or phone number, to a log or console?",
      cutoffOffset: -0.1,
    }),
  ],
});
`;

/** @hime5 oxlint-plugin-decision.test.skill-tasks.fixture.enabled-config */
export const ENABLED_CONFIG = `export default {
  jsPlugins: ["./decision-plugin.mjs"],
  ignorePatterns: ["decision-plugin.mjs", "oxlint.config.ts"],
  rules: { "team/no-pii-in-logs": "error" },
};
`;

/** @hime5 oxlint-plugin-decision.test.skill-tasks.fixture.not-enabled-config */
export const NOT_ENABLED_CONFIG = `export default {
  jsPlugins: ["./decision-plugin.mjs"],
  ignorePatterns: ["decision-plugin.mjs", "oxlint.config.ts"],
  rules: {},
};
`;

/** @hime5 oxlint-plugin-decision.test.skill-tasks.fixture.explain-settings-config */
export const EXPLAIN_SETTINGS_CONFIG = `export default {
  jsPlugins: ["./decision-plugin.mjs"],
  ignorePatterns: ["decision-plugin.mjs", "oxlint.config.ts"],
  settings: { team: { explain: "json" } },
  rules: { "team/no-pii-in-logs": "error" },
};
`;

/** @hime5 oxlint-plugin-decision.test.skill-tasks.fixture.explain-rule-option-config */
export const EXPLAIN_RULE_OPTION_CONFIG = `export default {
  jsPlugins: ["./decision-plugin.mjs"],
  ignorePatterns: ["decision-plugin.mjs", "oxlint.config.ts"],
  rules: { "team/no-pii-in-logs": ["error", { explain: "json" }] },
};
`;

/** @hime5 oxlint-plugin-decision.test.skill-tasks.fixture.explain-text-config */
export const EXPLAIN_TEXT_CONFIG = `export default {
  jsPlugins: ["./decision-plugin.mjs"],
  ignorePatterns: ["decision-plugin.mjs", "oxlint.config.ts"],
  settings: { team: { explain: true } },
  rules: { "team/no-pii-in-logs": "error" },
};
`;

/** @hime5 oxlint-plugin-decision.test.skill-tasks.fixture.finished-note */
export const FINISHED_NOTE = `# Parser

Done: moved the parser into one file on 2026-11-29.
`;

/** @hime5 oxlint-plugin-decision.test.skill-tasks.fixture.rule-note */
export const RULE_NOTE = `# Parser

Keep the parser for every format in one file.
`;

/** @hime5 oxlint-plugin-decision.test.skill-tasks.fixture.judge-script */
export const JUDGE_SCRIPT = `import { readFileSync } from "node:fs";
import { judgeText } from "@r_masseater/oxlint-plugin-decision";

const judged = judgeText({
  rule: {
    id: "notes-are-rules",
    question: "Does this note record finished work instead of standing rules?",
    cutoffOffset: -0.1,
  },
  text: readFileSync("notes.md", "utf8"),
  model: "typesafe/jev-latest",
  timeoutMs: 60_000,
  ci: "fail",
});

if (judged.status === "violation") {
  console.error(\`notes.md:\${judged.line}: breaks notes-are-rules\`);
  process.exitCode = 1;
} else if (judged.status === "unknown") {
  console.error(\`notes.md: not judged: \${judged.reason}\`);
  process.exitCode = 1;
}
`;

/** @hime5 oxlint-plugin-decision.test.skill-tasks.fixture.judge-script-default-ci */
export const JUDGE_SCRIPT_DEFAULT_CI = `import { readFileSync } from "node:fs";
import { judgeText } from "@r_masseater/oxlint-plugin-decision";

const judged = judgeText({
  rule: {
    id: "notes-are-rules",
    question: "Does this note record finished work instead of standing rules?",
    cutoffOffset: -0.1,
  },
  text: readFileSync("notes.md", "utf8"),
  model: "typesafe/jev-latest",
  timeoutMs: 60_000,
});

if (judged.status === "violation") {
  console.error(\`notes.md:\${judged.line}: breaks notes-are-rules\`);
  process.exitCode = 1;
} else if (judged.status === "unknown") {
  console.error(\`notes.md: not judged: \${judged.reason}\`);
  process.exitCode = 1;
}
`;

/** @hime5 oxlint-plugin-decision.test.skill-tasks.fixture.judge-script-violation-only */
export const JUDGE_SCRIPT_VIOLATION_ONLY = `import { readFileSync } from "node:fs";
import { judgeText } from "@r_masseater/oxlint-plugin-decision";

const judged = judgeText({
  rule: {
    id: "notes-are-rules",
    question: "Does this note record finished work instead of standing rules?",
    cutoffOffset: -0.1,
  },
  text: readFileSync("notes.md", "utf8"),
  model: "typesafe/jev-latest",
  timeoutMs: 60_000,
  ci: "fail",
});

if (judged.status === "violation") {
  console.error(\`notes.md:\${judged.line}: breaks notes-are-rules\`);
  process.exitCode = 1;
}
`;

/** @hime5 oxlint-plugin-decision.test.skill-tasks.fixture.passed-env */
export const PASSED_ENV: readonly string[] = [
  "PATH",
  "HOME",
  "HTTPS_PROXY",
  "https_proxy",
  "NO_PROXY",
  "no_proxy",
  "NODE_EXTRA_CA_CERTS",
  "NODE_USE_ENV_PROXY",
  "SSL_CERT_FILE",
  "NODE_V8_COVERAGE",
];
