import { TOOL_NAME } from "#/tool-name.ts";

/** @hime5 oxlint-plugin-decision.messages.messages */
export const MESSAGES = {
  yes: "[{{id}}] {{model}} answered yes ({{score}} >= {{cutoff}}): {{question}}",
  unanswered: `${TOOL_NAME}: {{reason}}; {{questions}} questions about this file have no answer`,
  unlocated: `${TOOL_NAME}: {{reason}} while locating [{{id}}]; the finding is reported at the file level`,
} as const;
