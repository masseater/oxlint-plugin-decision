import type { Context } from "@oxlint/plugins";
import { Array as Arr, Result, pipe } from "effect";

import { noteFirst, warnOnce } from "#/notices.ts";
import { CI_BEHAVIOR } from "#/options/index.ts";
import { startAsking } from "#/settle-asks/index.ts";

import { policyFor, unsetEnvOf } from "./environment.ts";
import type { AskingPolicy } from "./environment.ts";
import { failForUnanswered } from "./failures.ts";
import type { ModelMatches } from "./judge-matches.ts";
import type { Match, ModelRef, ResolvedOptions, ResolvedRule } from "./match.ts";
import { fileIn, reportModels } from "./report.ts";

/** @hime5 oxlint-plugin-decision.judge-file.file-start */
const FILE_START = { start: { line: 1, column: 0 }, end: { line: 1, column: 0 } } as const;

/** @hime5 oxlint-plugin-decision.judge-file.active-rule */
export interface ActiveRule {
  readonly reporter: Context;
  readonly rule: ResolvedRule;
}

/** @hime5 oxlint-plugin-decision.judge-file.collected-file */
export interface CollectedFile {
  readonly options: ResolvedOptions;
  readonly first: Context;
  readonly activeRules: ReadonlyMap<string, ActiveRule>;
  readonly matches: readonly Match[];
}

const modelsOf = (
  activeRules: readonly ActiveRule[],
): readonly (readonly [ModelRef, Context])[] => {
  const byId = new Map<string, readonly [ModelRef, Context]>();
  for (const { rule, reporter } of activeRules) {
    for (const model of rule.models) {
      byId.getOrInsert(model.id, [model, reporter]);
    }
  }
  return [...byId.values()];
};

/** @hime5 oxlint-plugin-decision.judge-file.missing-credentials */
interface MissingCredentials {
  readonly provider: string;
  readonly reporter: Context;
  readonly unset: readonly string[];
}

const withCredentials = ([model, reporter]: readonly [ModelRef, Context]): Result.Result<
  ModelRef,
  MissingCredentials
> => {
  const { name, requiredEnv } = model.provider;
  const unset = unsetEnvOf(requiredEnv);
  if (Arr.isReadonlyArrayEmpty(unset)) {
    return Result.succeed(model);
  }
  return Result.fail({ provider: name, reporter, unset });
};

const reportMissing = (
  { provider, reporter, unset }: MissingCredentials,
  file: string,
  policy: AskingPolicy,
): void => {
  const reason = `${pipe(unset, Arr.join(", "))} is not set`;
  if (policy === CI_BEHAVIOR.skip) {
    warnOnce(`missing:${provider}`, `${reason}, skipping ${provider} models`);
  } else if (noteFirst(`raised-missing:${provider}`)) {
    const questions = `the ${provider}`;
    failForUnanswered({ file, reporter, loc: FILE_START, reason, questions });
  }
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
  models: readonly ModelRef[],
  matches: readonly Match[],
): readonly ModelMatches[] =>
  pipe(
    models,
    Arr.map((model) => ({ model, matches: matchesFor(model, matches) })),
    Arr.filter((one) => Arr.isReadonlyArrayNonEmpty(one.matches)),
  );

const askingFor = ({ first, options }: CollectedFile): ReturnType<typeof startAsking> => {
  const { cwd, filename, sourceCode } = first;
  const linted = `${filename}\n${sourceCode.text}`;
  return startAsking({ cwd, timeoutMs: options.timeoutMs, linted });
};

const reportFile = (collected: CollectedFile, policy: AskingPolicy): void => {
  const { first, options, activeRules, matches } = collected;
  const file = fileIn(first);
  const [usable, missing] = Arr.partition(modelsOf([...activeRules.values()]), withCredentials);
  for (const one of missing) {
    reportMissing(one, file, policy);
  }
  const models = modelMatchesOf(usable, matches);
  if (Arr.isReadonlyArrayNonEmpty(models)) {
    const asking = askingFor(collected);
    reportModels({ file, explain: options.explain, policy, asking }, models);
    asking.finish();
  }
};

export const judgeFile = (file: CollectedFile): void => {
  const policy = policyFor(file.options.ci);
  if (policy === CI_BEHAVIOR.off) {
    warnOnce(
      "ci-off",
      'CI is set, so no decision model is asked. Set ci to "fail" or "skip" to run the rules in CI.',
    );
  } else {
    reportFile(file, policy);
  }
};
