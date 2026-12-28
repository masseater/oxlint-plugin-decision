import type { Context, CreateOnceRule, VisitorWithHooks } from "@oxlint/plugins";
import { Array as Arr, Function as Fn, Record as Rec, pipe } from "effect";

import { ruleOptionsSchema } from "#/options/index.ts";

import { isSwitchedOff, unsetEnvOf, warnSwitchedOff } from "./environment.ts";
import { fileMatches } from "./file-matches.ts";
import type { CheckedRule, ResolvedOptions, SyntaxNode } from "./match.ts";
import { MESSAGES } from "./messages.ts";
import { TARGET_NODE_TYPES, matchedNodes } from "./nodes.ts";

type FileMatches = ReturnType<typeof fileMatches>;

const collectingVisitor = (
  matches: FileMatches,
  rule: CheckedRule,
  context: Context,
): VisitorWithHooks => {
  const { target } = rule;
  const collect = (node: SyntaxNode): void => {
    for (const matched of matchedNodes(target, node)) {
      matches.collect(rule, matched);
    }
  };
  const nodeTypes: readonly string[] = TARGET_NODE_TYPES[target];
  const collecting = pipe(
    nodeTypes,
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
    "Program:exit": matches.finish,
    after: matches.drop,
  };
};

const visitorFor =
  (matches: FileMatches, rule: CheckedRule): CreateOnceRule["createOnce"] =>
  (context): VisitorWithHooks => {
    if (isSwitchedOff()) {
      warnSwitchedOff();
      return {};
    }
    if (Arr.isReadonlyArrayNonEmpty(unsetEnvOf(rule.env ?? []))) {
      return {};
    }
    return collectingVisitor(matches, rule, context);
  };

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
        createOnce: visitorFor(matches, rule),
      },
    ]),
    Rec.fromEntries,
  );
};
