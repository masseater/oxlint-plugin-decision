import type { Context } from "@oxlint/plugins";
import { MutableRef, Option } from "effect";

import { judgeFile } from "./judge-file.ts";
import type { ActiveRule, CollectedFile } from "./judge-file.ts";
import type { CheckedRule, Match, ResolvedOptions, SyntaxNode } from "./match.ts";
import { isSelected, reportLocOf } from "./nodes.ts";
import { sourceOf } from "./snippet.ts";

/** @hime5 oxlint-plugin-decision.file-matches.open-file */
interface OpenFile extends CollectedFile {
  readonly kind: "open";
  readonly activeRules: Map<string, ActiveRule>;
  readonly matches: Match[];
}

/** @hime5 oxlint-plugin-decision.file-matches.file-state */
type FileState = OpenFile | { readonly kind: "closed" };

/** @hime5 oxlint-plugin-decision.file-matches.closed */
const CLOSED: FileState = { kind: "closed" };

/** @hime5 oxlint-plugin-decision.file-matches.file-matches */
interface FileMatches {
  readonly join: (rule: CheckedRule, reporter: Context) => void;
  readonly collect: (rule: CheckedRule, node: SyntaxNode) => void;
  readonly finish: () => void;
  readonly drop: () => void;
}

const matchOf = ({ reporter, rule }: ActiveRule, node: SyntaxNode): Option.Option<Match> =>
  sourceOf(reporter, node, rule.context).pipe(
    Option.map((source) => ({
      ...source,
      rule,
      reporter,
      loc: reportLocOf(reporter, node, rule.target),
    })),
  );

export const fileMatches = (
  optionsFor: (settings: Context["settings"]) => ResolvedOptions,
): FileMatches => {
  const state = MutableRef.make<FileState>(CLOSED);
  const opened = (first: Context): OpenFile => {
    const now = MutableRef.get(state);
    if (now.kind === "open") {
      return now;
    }
    const file: OpenFile = {
      kind: "open",
      options: optionsFor(first.settings),
      first,
      activeRules: new Map(),
      matches: [],
    };
    MutableRef.set(state, file);
    return file;
  };
  return {
    join: (rule, reporter): void => {
      const { options, activeRules } = opened(reporter);
      const [ruleOptions] = reporter.options;
      activeRules.set(rule.id, { reporter, rule: options.ruleFor(rule, ruleOptions) });
    },
    collect: (rule, node): void => {
      const file = MutableRef.get(state);
      if (file.kind === "open") {
        const found = Option.fromUndefinedOr(file.activeRules.get(rule.id)).pipe(
          Option.filter((active) => isSelected(active.reporter, node, active.rule)),
          Option.flatMap((active) => matchOf(active, node)),
        );
        file.matches.push(...Option.toArray(found));
      }
    },
    finish: (): void => {
      const file = MutableRef.getAndSet(state, CLOSED);
      if (file.kind === "open") {
        judgeFile(file);
      }
    },
    drop: (): void => {
      MutableRef.set(state, CLOSED);
    },
  };
};
