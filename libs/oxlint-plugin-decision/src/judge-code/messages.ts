import { TOOL_NAME } from "#/tool-name.ts";

/** @hime5 oxlint-plugin-decision.messages.messages */
export const MESSAGES = {
  yes: "[{{id}}] {{model}} answered yes ({{score}} >= {{cutoff}}): {{question}}",
  unanswered: `${TOOL_NAME}: {{reason}}; {{questions}} questions about this file have no answer`,
  unlocated: `${TOOL_NAME}: {{reason}} while locating [{{id}}]; the finding is reported where the code starts`,
  tooLong: "[{{id}}] {{reason}}; split it into parts that the model can read",
} as const;
