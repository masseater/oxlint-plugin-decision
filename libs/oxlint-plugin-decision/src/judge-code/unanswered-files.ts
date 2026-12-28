import { once } from "@r_masseater/quinvaro";
import { Console, Effect } from "effect";

import { TOOL_NAME } from "#/tool-name.ts";

/** @hime5 oxlint-plugin-decision.unanswered-files.files-by-reason */
const filesByReason = new Map<string, Set<string>>();

/** @hime5 oxlint-plugin-decision.unanswered-files.plural-rules */
const plurals = new Intl.PluralRules("en");

const filesHave = (count: number): string => {
  if (plurals.select(count) === "one") {
    return `${String(count)} file has`;
  }
  return `${String(count)} files have`;
};

const printCounts = (): void => {
  for (const [reason, files] of filesByReason) {
    const line = `${TOOL_NAME}: ${filesHave(files.size)} questions without an answer: ${reason}`;
    Effect.runFork(Console.warn(line));
  }
};

/** @hime5 oxlint-plugin-decision.unanswered-files.print-at-exit */
const printAtExit = once(() => globalThis.process.once("exit", printCounts));

export const countUnansweredFile = (reason: string, filename: string): void => {
  printAtExit();
  filesByReason.getOrInsertComputed(reason, () => new Set<string>()).add(filename);
};
