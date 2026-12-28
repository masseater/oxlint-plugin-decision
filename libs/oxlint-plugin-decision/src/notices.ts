import { Console, Effect } from "effect";

import { TOOL_NAME } from "#/tool-name.ts";

/** @hime5 oxlint-plugin-decision.notices.given */
const given = new Set<string>();

export const noteFirst = (notice: string): boolean => {
  const isFirst = !given.has(notice);
  given.add(notice);
  return isFirst;
};

export const warnOnce = (notice: string, message: string): void => {
  if (noteFirst(notice)) {
    Effect.runFork(Console.warn(`${TOOL_NAME}: ${message}`));
  }
};

export const warnOfTroubles = (troubles: readonly string[]): void => {
  for (const trouble of troubles) {
    warnOnce(trouble, trouble);
  }
};
