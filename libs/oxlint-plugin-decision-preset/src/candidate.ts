import type { defineDecisionRule } from "@r_masseater/oxlint-plugin-decision";

type Select = NonNullable<Parameters<typeof defineDecisionRule>[0]["select"]>;

export type SyntaxNode = Parameters<Select>[0];

export type Candidate = Parameters<Select>[1];
