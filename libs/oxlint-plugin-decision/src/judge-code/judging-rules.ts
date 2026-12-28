import type { CreateOnceRule, VisitorWithHooks } from "@oxlint/plugins";
import { Array as Arr, Function as Fn, Record as Rec, pipe } from "effect";

import { DEFAULT_TARGET, ruleOptionsSchema } from "#/options/index.ts";

import { isSwitchedOff, unsetEnvOf } from "./environment.ts";
import { fileBatch } from "./file-batch.ts";
import type { DecisionRule, ResolvedOptions, SyntaxNode } from "./match.ts";
import { MESSAGES } from "./messages.ts";
import { TARGET_NODE_TYPES, matchedNodes } from "./nodes.ts";

type FileBatch = ReturnType<typeof fileBatch>;

const visitorFor =
  (batch: FileBatch, rule: DecisionRule): CreateOnceRule["createOnce"] =>
  (context): VisitorWithHooks => {
    const { env = [], target = DEFAULT_TARGET } = rule;
    if (isSwitchedOff() || Arr.isReadonlyArrayNonEmpty(unsetEnvOf(env))) {
      return {};
    }
    const collect = (node: SyntaxNode): void => {
      for (const matched of matchedNodes(target, node)) {
        batch.collect(rule, matched);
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
        batch.join(rule, context);
        collectFile(node);
      },
      "Program:exit": batch.finish,
      after: batch.drop,
    };
  };

/** @hime5 oxlint-plugin-decision.judging-rules.judging */
interface Judging {
  readonly name: string;
  readonly rules: readonly DecisionRule[];
  readonly optionsFor: (settings: unknown) => ResolvedOptions;
}

export const judgingRules = ({
  name,
  rules,
  optionsFor,
}: Judging): Readonly<Record<string, CreateOnceRule>> => {
  const batch = fileBatch((settings) => optionsFor(settings[name]));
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
        createOnce: visitorFor(batch, rule),
      },
    ]),
    Rec.fromEntries,
  );
};
