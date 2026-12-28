import type { Context } from "@oxlint/plugins";
import { MutableRef, Option } from "effect";

import { judgeFile } from "./judge-file.ts";
import type { Part } from "./judge-file.ts";
import type { DecisionRule, Match, ResolvedOptions, SelectedNode } from "./match.ts";
import { isSelected, reportLocOf } from "./nodes.ts";
import { sourceOf, truncateSnippet } from "./snippet.ts";

/** @hime5 oxlint-plugin-decision.file-batch.open-batch */
interface OpenBatch {
  readonly kind: "open";
  readonly options: ResolvedOptions;
  readonly first: Context;
  readonly parts: Map<string, Part>;
  readonly matches: Match[];
}

/** @hime5 oxlint-plugin-decision.file-batch.batch-state */
type BatchState = OpenBatch | { readonly kind: "closed" };

/** @hime5 oxlint-plugin-decision.file-batch.closed */
const CLOSED: BatchState = { kind: "closed" };

/** @hime5 oxlint-plugin-decision.file-batch.file-batch */
interface FileBatch {
  readonly join: (rule: DecisionRule, reporter: Context) => void;
  readonly collect: (rule: DecisionRule, node: SelectedNode) => void;
  readonly finish: () => void;
  readonly drop: () => void;
}

const matchOf = (
  { reporter, rule }: Part,
  node: SelectedNode,
  maxSnippetChars: number,
): Option.Option<Match> =>
  sourceOf(reporter, node, rule.context).pipe(
    Option.map((source) => ({
      ...source,
      snippet: truncateSnippet(source.snippet, maxSnippetChars),
      rule,
      reporter,
      loc: reportLocOf(reporter, node, rule.target),
      location: rule.location.pipe(Option.filter(() => source.snippet.length <= maxSnippetChars)),
    })),
  );

export const fileBatch = (
  optionsFor: (settings: Context["settings"]) => ResolvedOptions,
): FileBatch => {
  const state = MutableRef.make<BatchState>(CLOSED);
  const opened = (first: Context): OpenBatch => {
    const now = MutableRef.get(state);
    if (now.kind === "open") {
      return now;
    }
    const batch: OpenBatch = {
      kind: "open",
      options: optionsFor(first.settings),
      first,
      parts: new Map(),
      matches: [],
    };
    MutableRef.set(state, batch);
    return batch;
  };
  return {
    join: (rule, reporter): void => {
      const { options, parts } = opened(reporter);
      const [ruleOptions] = reporter.options;
      parts.set(rule.id, { reporter, rule: options.ruleFor(rule, ruleOptions) });
    },
    collect: (rule, node): void => {
      const batch = MutableRef.get(state);
      if (batch.kind === "open") {
        const found = Option.fromUndefinedOr(batch.parts.get(rule.id)).pipe(
          Option.filter((part) => isSelected(part.reporter, node, part.rule)),
          Option.flatMap((part) => matchOf(part, node, batch.options.maxSnippetChars)),
        );
        batch.matches.push(...Option.toArray(found));
      }
    },
    finish: (): void => {
      const batch = MutableRef.getAndSet(state, CLOSED);
      if (batch.kind === "open") {
        judgeFile(batch);
      }
    },
    drop: (): void => {
      MutableRef.set(state, CLOSED);
    },
  };
};
