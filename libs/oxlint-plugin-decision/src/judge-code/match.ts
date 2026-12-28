import type { Context, Location } from "@oxlint/plugins";

import type { optionsFrom } from "#/options/index.ts";

export type ResolvedOptions = ReturnType<ReturnType<typeof optionsFrom>>;

export type ResolvedRule = ReturnType<ResolvedOptions["ruleFor"]>;

export type DecisionRule = Parameters<ResolvedOptions["ruleFor"]>[0];

export type ModelRef = ResolvedRule["models"][number];

export type SelectedNode = Parameters<NonNullable<ResolvedRule["select"]>>[0];

/** @hime5 oxlint-plugin-decision.match.source */
export interface Source {
  readonly snippet: string;
  readonly context?: string;
}

/** @hime5 oxlint-plugin-decision.match.match */
export interface Match extends Source {
  readonly rule: ResolvedRule;
  readonly reporter: Context;
  readonly loc: Location;
  readonly location: ResolvedRule["location"];
}
