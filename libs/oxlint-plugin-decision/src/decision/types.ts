import type { Context, ESTree, Location, Range } from "@oxlint/plugins";
import type { Config } from "effect";

import type { DecisionModel } from "./models.ts";
import type {
  CiBehaviorSchema,
  EnclosingKindSchema,
  ExplainSettingSchema,
  RuleAnswerSchema,
  RuleContextSchema,
  SeveritySchema,
  TargetSchema,
} from "./schema.ts";

export type Frozen<Value> = Value extends (...args: never) => unknown
  ? Value
  : Value extends object
    ? { readonly [Key in keyof Value]: Frozen<Value[Key]> }
    : Value;

/** @hime5 oxlint-plugin-decision.types.selected-node */
export type SelectedNode = Frozen<ESTree.Node>;

/** @hime5 oxlint-plugin-decision.types.select-match */
export interface SelectMatch {
  readonly name: string | undefined;
  readonly context: Context;
}

export type Target = typeof TargetSchema.Type;

export type CiBehavior = typeof CiBehaviorSchema.Type;

/** @hime5 oxlint-plugin-decision.types.model-spec */
export type ModelSpec = DecisionModel | readonly DecisionModel[];

export type ExplainSetting = typeof ExplainSettingSchema.Type;

/** @hime5 oxlint-plugin-decision.types.rule-location */
export interface RuleLocation {
  readonly question: string;
  readonly cutoffOffset?: number;
}

/** @hime5 oxlint-plugin-decision.types.resolved-location */
export interface ResolvedLocation {
  readonly question: string;
  readonly cutoff: number;
}

export type EnclosingKind = typeof EnclosingKindSchema.Type;

export type RuleContext = typeof RuleContextSchema.Type;

export type Severity = typeof SeveritySchema.Type;

export type RuleAnswer = typeof RuleAnswerSchema.Type;

/** @hime5 oxlint-plugin-decision.types.decision-rule */
export interface DecisionRule {
  readonly id: string;
  readonly target: Target;
  readonly question: string;
  readonly cutoffOffset?: number;
  readonly env?: readonly string[];
  readonly message?: string;
  readonly select?: (node: SelectedNode, match: SelectMatch) => boolean;
  readonly location?: RuleLocation;
  readonly model?: ModelSpec;
  readonly context?: RuleContext;
  readonly answer?: RuleAnswer;
}

/** @hime5 oxlint-plugin-decision.types.decision-options */
export interface DecisionOptions {
  readonly ci?: CiBehavior;
  readonly timeoutMs?: number;
  readonly maxSnippetChars?: number;
  readonly model?: ModelSpec;
  readonly explain?: ExplainSetting;
}

/** @hime5 oxlint-plugin-decision.types.noul-question */
export interface NoulQuestion {
  readonly type: "noul";
  readonly instructions: string;
}

/** @hime5 oxlint-plugin-decision.types.choice-question */
export interface ChoiceQuestion {
  readonly type: "choice";
  readonly instructions: string;
  readonly criteria: Readonly<Record<string, string | null>>;
}

/** @hime5 oxlint-plugin-decision.types.question */
export type Question = NoulQuestion | ChoiceQuestion;

/** @hime5 oxlint-plugin-decision.types.asked-verdict */
export interface AskedVerdict {
  readonly kind: "verdict";
  readonly question: string;
  readonly answer: RuleAnswer;
}

/** @hime5 oxlint-plugin-decision.types.asked-line */
export interface AskedLine {
  readonly kind: "line";
  readonly question: string;
  readonly place: string;
  readonly candidates: Readonly<Record<string, LineRange>>;
}

/** @hime5 oxlint-plugin-decision.types.ask */
export interface Ask {
  readonly snippet: string;
  readonly context?: string;
  readonly about: AskedVerdict | AskedLine;
}

/** @hime5 oxlint-plugin-decision.types.noul-answer */
export interface NoulAnswer {
  readonly type: "noul";
  readonly noul: number;
}

/** @hime5 oxlint-plugin-decision.types.choice-answer */
export interface ChoiceAnswer {
  readonly type: "choice";
  readonly choice: string;
  readonly probabilities?: Readonly<Record<string, number>> | undefined;
}

/** @hime5 oxlint-plugin-decision.types.answer */
export type Answer = NoulAnswer | ChoiceAnswer;

/** @hime5 oxlint-plugin-decision.types.answered */
export interface Answered {
  readonly ok: true;
  readonly answer: Answer;
  readonly model: string;
  readonly cached: boolean;
}

/** @hime5 oxlint-plugin-decision.types.settled */
export type Settled = Answered | { readonly ok: false; readonly reason: string };

/** @hime5 oxlint-plugin-decision.types.keyed-ask */
export interface KeyedAsk extends Ask {
  readonly key: string;
}

/** @hime5 oxlint-plugin-decision.types.job */
export interface Job {
  readonly provider: string;
  readonly endpoint: string;
  readonly model: string;
  readonly asks: readonly KeyedAsk[];
}

/** @hime5 oxlint-plugin-decision.types.jobs-message */
export interface JobsMessage {
  readonly kind: "jobs";
  readonly cwd: string;
  readonly leftMs: number;
  readonly holdMs: number;
  readonly jobs: readonly Job[];
}

/** @hime5 oxlint-plugin-decision.types.worker-message */
export type WorkerMessage = JobsMessage | { readonly kind: "close" };

/** @hime5 oxlint-plugin-decision.types.worker-reply */
export interface WorkerReply {
  readonly settled: Readonly<Record<string, Settled>>;
  readonly troubles: readonly string[];
  readonly tookMs: number;
}

/** @hime5 oxlint-plugin-decision.types.decision-provider */
export interface DecisionProvider {
  readonly name: string;
  readonly requiredEnv: readonly string[];
  readonly models: RegExp;
  readonly endpoint: Config.Config<string>;
}

/** @hime5 oxlint-plugin-decision.types.decision-plugin-setup */
export interface DecisionPluginSetup extends DecisionOptions {
  readonly name?: string;
  readonly rules: readonly DecisionRule[];
}

/** @hime5 oxlint-plugin-decision.types.decision-plugin */
export interface DecisionPlugin {
  readonly meta: { readonly name: string };
  readonly rules: Readonly<Record<string, object>>;
}

/** @hime5 oxlint-plugin-decision.types.model-ref */
export interface ModelRef {
  readonly id: string;
  readonly provider: DecisionProvider;
  readonly model: string;
}

/** @hime5 oxlint-plugin-decision.types.resolved-rule */
export interface ResolvedRule extends Omit<DecisionRule, "cutoffOffset" | "location" | "answer"> {
  readonly cutoff: number;
  readonly location?: ResolvedLocation;
  readonly models: readonly ModelRef[];
  readonly answer: RuleAnswer;
}

/** @hime5 oxlint-plugin-decision.types.resolved-options */
export interface ResolvedOptions {
  readonly ci: CiBehavior;
  readonly timeoutMs: number;
  readonly maxSnippetChars: number;
  readonly explain: ExplainSetting;
  readonly rules: readonly ResolvedRule[];
}

/** @hime5 oxlint-plugin-decision.types.request-match */
export interface RequestMatch {
  readonly rule: Pick<ResolvedRule, "question" | "location" | "answer">;
  readonly snippet: string;
  readonly truncated: boolean;
  readonly context?: string;
}

/** @hime5 oxlint-plugin-decision.types.match */
export interface Match extends RequestMatch {
  readonly rule: ResolvedRule;
  readonly loc: Location;
}

/** @hime5 oxlint-plugin-decision.types.verdict */
export interface Verdict {
  readonly answer: string;
  readonly probability: number;
}

/** @hime5 oxlint-plugin-decision.types.line-range */
export interface LineRange {
  readonly start: number;
  readonly end: number;
}

/** @hime5 oxlint-plugin-decision.types.ast-node */
export interface AstNode {
  readonly type: string;
  readonly range: Range;
  readonly loc: Location;
  readonly parent?: AstNode | null;
  readonly init?: unknown;
  readonly value?: unknown;
  readonly id?: AstNode | null;
  readonly key?: AstNode;
  readonly callee?: AstNode;
  readonly openingElement?: { readonly loc: Location; readonly name?: AstNode } | null;
}
