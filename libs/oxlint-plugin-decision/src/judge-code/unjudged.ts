import { once } from "@r_masseater/quinvaro";
import { Boolean as Bool, Console, Effect, Function as Fn } from "effect";

import { PREFIX } from "#/decision/index.ts";

/** @hime5 oxlint-plugin-decision.unjudged.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 oxlint-plugin-decision.unjudged.one-file */
const ONE_FILE = 1;

/** @hime5 oxlint-plugin-decision.unjudged.files-by-reason */
const filesByReason = new Map<string, Set<string>>();

const filesHave = (count: number): string =>
  Bool.match(count === ONE_FILE, {
    onTrue: () => "1 file has",
    onFalse: () => `${String(count)} files have`,
  });

const printCounts = (): void => {
  for (const [reason, files] of filesByReason) {
    const line = `${PREFIX}: ${filesHave(files.size)} questions without an answer: ${reason}`;
    Effect.runFork(Console.warn(line));
  }
};

/** @hime5 oxlint-plugin-decision.unjudged.print-at-exit */
const printAtExit = once(() => globalThis.process.once("exit", printCounts));

export const countUnjudged: {
  (filename: string): (reason: string) => void;
  (reason: string, filename: string): void;
} = Fn.dual(DATA_FIRST_ARITY, (reason: string, filename: string): void => {
  printAtExit();
  filesByReason.getOrInsertComputed(reason, () => new Set<string>()).add(filename);
});
