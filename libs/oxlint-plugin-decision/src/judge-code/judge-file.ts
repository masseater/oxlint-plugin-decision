import type { Context } from "@oxlint/plugins";
import { Array as Arr, pipe } from "effect";

import { isFirstNotice, warnOnce } from "#/notices.ts";
import { startAsking } from "#/settle-asks/index.ts";

import { policyFor, unsetEnvOf } from "./environment.ts";
import { failForUnanswered } from "./failures.ts";
import type { ModelMatches } from "./judge-matches.ts";
import type { Match, ModelRef, ResolvedOptions, ResolvedRule } from "./match.ts";
import { reportModels } from "./report.ts";

/** @hime5 oxlint-plugin-decision.judge-file.file-start */
const FILE_START = { start: { line: 1, column: 0 }, end: { line: 1, column: 0 } } as const;

/** @hime5 oxlint-plugin-decision.judge-file.part */
export interface Part {
  readonly reporter: Context;
  readonly rule: ResolvedRule;
}

/** @hime5 oxlint-plugin-decision.judge-file.collected-file */
interface CollectedFile {
  readonly options: ResolvedOptions;
  readonly first: Context;
  readonly parts: ReadonlyMap<string, Part>;
  readonly matches: readonly Match[];
}

const isAvailable = ({ provider }: ModelRef, reporter: Context, fails: boolean): boolean => {
  const { name, requiredEnv } = provider;
  const unset = unsetEnvOf(requiredEnv);
  if (Arr.isReadonlyArrayEmpty(unset)) {
    return true;
  }
  const reason = `${pipe(unset, Arr.join(", "))} is not set`;
  if (!fails) {
    warnOnce(`missing:${name}`, `${reason}, skipping ${name} models`);
  } else if (isFirstNotice(`raised-missing:${name}`)) {
    failForUnanswered({ reporter, loc: FILE_START, reason, questions: `the ${name}` });
  }
  return false;
};

const modelsOf = (parts: readonly Part[]): readonly (readonly [ModelRef, Context])[] => {
  const byId = new Map<string, readonly [ModelRef, Context]>();
  for (const { rule, reporter } of parts) {
    for (const model of rule.models) {
      byId.getOrInsert(model.id, [model, reporter]);
    }
  }
  return [...byId.values()];
};

const matchesFor = ({ id }: ModelRef, matches: readonly Match[]): readonly Match[] =>
  pipe(
    matches,
    Arr.filter(({ rule }) =>
      pipe(
        rule.models,
        Arr.some((model) => model.id === id),
      ),
    ),
  );

const modelMatchesOf = (
  { parts, matches }: CollectedFile,
  fails: boolean,
): readonly ModelMatches[] =>
  pipe(
    modelsOf([...parts.values()]),
    Arr.filter(([model, reporter]) => isAvailable(model, reporter, fails)),
    Arr.map(([model]) => ({ model, matches: matchesFor(model, matches) })),
    Arr.filter((one) => Arr.isReadonlyArrayNonEmpty(one.matches)),
  );

const reportFile = (file: CollectedFile, fails: boolean): void => {
  const { cwd, filename } = file.first;
  const { explain, timeoutMs } = file.options;
  const models = modelMatchesOf(file, fails);
  if (Arr.isReadonlyArrayNonEmpty(models)) {
    const asking = startAsking({ cwd, timeoutMs });
    reportModels({ cwd, filename, explain, fails, asking }, models);
    asking.finish();
  }
};

export const judgeFile = (file: CollectedFile): void => {
  const policy = policyFor(file.options.ci);
  if (policy === "off") {
    warnOnce(
      "ci-off",
      'CI is set, so no decision model is asked. Set ci to "fail" or "skip" to run the rules in CI.',
    );
  } else {
    reportFile(file, policy === "fail");
  }
};
