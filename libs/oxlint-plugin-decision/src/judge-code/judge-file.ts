import type { Context } from "@oxlint/plugins";
import { Array as Arr, Effect, pipe } from "effect";

import { noteFirst, warnOnce } from "#/notices.ts";
import { CI_BEHAVIOR } from "#/options/index.ts";

import { policyFor, unsetEnvOf } from "./environment.ts";
import type { AskingPolicy } from "./environment.ts";
import { failForUnanswered } from "./failures.ts";
import type { ModelMatches } from "./judge-matches.ts";
import type { Match, ModelRef, ResolvedOptions, ResolvedRule } from "./match.ts";
import { fileIn, reportModels } from "./report.ts";
import { startAsking } from "./settle-asks/index.ts";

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

const withCredentials = ([model, reporter]: readonly [ModelRef, Context]): Effect.Effect<
  ModelRef,
  MissingCredentials
> => {
  const { name, requiredEnv } = model.provider;
  return unsetEnvOf(requiredEnv).pipe(
    Effect.filterOrFail(Arr.isReadonlyArrayEmpty, (unset) => ({ provider: name, reporter, unset })),
    Effect.as(model),
  );
};

const reportMissing = Effect.fn(function* reportMissing(
  { provider, reporter, unset }: MissingCredentials,
  file: string,
  policy: AskingPolicy,
) {
  const reason = `${pipe(unset, Arr.join(", "))} is not set`;
  if (policy === CI_BEHAVIOR.skip) {
    yield* warnOnce(`missing:${provider}`, `${reason}, skipping ${provider} models`);
  } else if (yield* noteFirst(`raised-missing:${provider}`)) {
    const questions = `the ${provider}`;
    yield* failForUnanswered({ file, reporter, loc: FILE_START, reason, questions });
  }
});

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

const reportFile = Effect.fn(function* reportFile(collected: CollectedFile, policy: AskingPolicy) {
  const { first, options, activeRules, matches } = collected;
  const file = fileIn(first);
  const [usable, missing] = yield* Effect.partition(
    modelsOf([...activeRules.values()]),
    withCredentials,
    { concurrency: 1 },
  );
  for (const one of missing) {
    yield* reportMissing(one, file, policy);
  }
  const models = modelMatchesOf(usable, matches);
  if (Arr.isReadonlyArrayNonEmpty(models)) {
    const asking = askingFor(collected);
    yield* reportModels({ file, explain: options.explain, policy, asking }, models);
    yield* asking.finish;
  }
});

export const judgeFile = Effect.fn(function* judgeFile(file: CollectedFile) {
  const policy = yield* policyFor(file.options.ci);
  if (policy === CI_BEHAVIOR.off) {
    return yield* warnOnce(
      "ci-off",
      'CI is set, so no decision model is asked. Set ci to "fail" or "skip" to run the rules in CI.',
    );
  }
  return yield* reportFile(file, policy);
});
