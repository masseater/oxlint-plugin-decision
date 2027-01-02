import type { Context, CreateOnceRule, VisitorWithHooks } from "@oxlint/plugins";
import {
  Array as Arr,
  Context as Services,
  Effect,
  Function as Fn,
  Record as Rec,
  pipe,
} from "effect";

import { ruleOptionsSchema } from "#/options/index.ts";

import { isSwitchedOff, unsetEnvOf, warnSwitchedOff } from "./environment.ts";
import { fileMatches } from "./file-matches.ts";
import type { CheckedRule, ResolvedOptions, SyntaxNode } from "./match.ts";
import { MESSAGES } from "./messages.ts";
import { targetingOf } from "./nodes.ts";

type FileMatches = ReturnType<typeof fileMatches>;

const collectingVisitor = (
  matches: FileMatches,
  rule: CheckedRule,
  context: Context,
): VisitorWithHooks => {
  const { visited, asked } = targetingOf(rule.target);
  const collect = (node: SyntaxNode): void => {
    for (const one of asked(node)) {
      matches.collect(rule, one);
    }
  };
  const collecting = pipe(
    visited,
    Arr.map((type): readonly [string, typeof collect] => [type, collect]),
    Rec.fromEntries,
  );
  const { Program: collectFile = Fn.constVoid } = collecting;
  return {
    ...collecting,
    Program: (node): void => {
      matches.join(rule, context);
      collectFile(node);
    },
    "Program:exit": (): void => {
      Effect.runSyncWith(Services.empty())(matches.finish);
    },
    after: matches.drop,
  };
};

const visitorFor: (
  matches: FileMatches,
  rule: CheckedRule,
  context: Context,
) => Effect.Effect<VisitorWithHooks> = Effect.fn(function* visitorFor(matches, rule, context) {
  if (yield* isSwitchedOff) {
    yield* warnSwitchedOff;
    return {};
  }
  const unset = yield* unsetEnvOf(rule.env ?? []);
  if (Arr.isReadonlyArrayNonEmpty(unset)) {
    return {};
  }
  return collectingVisitor(matches, rule, context);
});

/** @hime5 oxlint-plugin-decision.judging-rules.judging */
interface Judging {
  readonly name: string;
  readonly rules: readonly CheckedRule[];
  readonly optionsFor: (settings: unknown) => ResolvedOptions;
}

export const judgingRules = ({
  name,
  rules,
  optionsFor,
}: Judging): Readonly<Record<string, CreateOnceRule>> => {
  const matches = fileMatches((settings) => optionsFor(settings[name]));
  const schema = ruleOptionsSchema();
  return pipe(
    rules,
    Arr.map((rule): readonly [string, CreateOnceRule] => [
      rule.id,
      {
        meta: {
          type: "problem",
          docs: { description: rule.question },
          schema,
          messages: MESSAGES,
        },
        createOnce: (context) => visitorFor(matches, rule, context).pipe(Effect.runSync),
      },
    ]),
    Rec.fromEntries,
  );
};
