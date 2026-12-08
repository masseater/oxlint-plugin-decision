import type { Context, ESTree, Location, Range } from "@oxlint/plugins";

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

/**
 * Deeply readonly view of a value that leaves functions as they are, so rule callbacks cannot
 * mutate AST nodes.
 */
export type Frozen<Value> = Value extends (...args: never) => unknown
  ? Value
  : Value extends object
    ? { readonly [Key in keyof Value]: Frozen<Value[Key]> }
    : Value;

/** Read-only AST node handed to a rule's select callback. */
export type SelectedNode = Frozen<ESTree.Node>;

/**
 * Extra facts passed to a select callback: the name the matched code is bound to and the lint
 * context.
 */
export interface SelectMatch {
  readonly name: string | undefined;
  readonly context: Context;
}

/** Kind of code a rule inspects: functions, calls, JSX elements or the whole file. */
export type Target = typeof TargetSchema.Type;

/** What the plugin does in CI when no model can answer: skip quietly or fail the run. */
export type CiBehavior = typeof CiBehaviorSchema.Type;

/**
 * One model or a list of models a rule or the plugin asks, with several meaning every model must
 * agree.
 */
export type ModelSpec = DecisionModel | readonly DecisionModel[];

/** Whether and how findings explain the verdict and probability the model gave. */
export type ExplainSetting = typeof ExplainSettingSchema.Type;

/**
 * Question and cutoff of a second check that asks the model where in the snippet the problem lies.
 */
export interface RuleLocation {
  readonly question: string;
  readonly cutoff: number;
}

/** Scope a rule can ask to see around a match: the enclosing function, class or block. */
export type EnclosingKind = typeof EnclosingKindSchema.Type;

/**
 * Extra source a rule sends beside the snippet: a line window, the enclosing scope, the leading
 * comment or the whole file.
 */
export type RuleContext = typeof RuleContextSchema.Type;

/** Rating of how serious a problem is, from none through info and warn to error. */
export type Severity = typeof SeveritySchema.Type;

/**
 * How a rule wants the model to answer: yes-or-no, a class from listed labels, or a severity
 * rating.
 */
export type RuleAnswer = typeof RuleAnswerSchema.Type;

/**
 * Lint rule judged by a model: what code it targets, the question asked, the probability cutoff for
 * reporting and optional selection, context and answer settings.
 */
export interface DecisionRule {
  readonly id: string;
  readonly target: Target;
  readonly question: string;
  readonly cutoff: number;
  readonly message?: string;
  readonly select?: (node: SelectedNode, match: SelectMatch) => boolean;
  readonly location?: RuleLocation;
  readonly model?: ModelSpec;
  readonly context?: RuleContext;
  readonly answer?: RuleAnswer;
}

/**
 * Plugin-wide settings shared by every rule: CI behavior, timeout, snippet size limit, default
 * model and explanations.
 */
export interface DecisionOptions {
  readonly ci?: CiBehavior;
  readonly timeoutMs?: number;
  readonly maxSnippetChars?: number;
  readonly model?: ModelSpec;
  readonly explain?: ExplainSetting;
}

/** Yes-or-no question sent to the model, answered with a probability of yes. */
export interface NoulQuestion {
  readonly type: "noul";
  readonly instructions: string;
}

/** Question asking the model to pick one label, sent with the label meanings as criteria. */
export interface ChoiceQuestion {
  readonly type: "choice";
  readonly instructions: string;
  readonly criteria: Readonly<Record<string, string | null>>;
}

/** Either kind of question in a model request. */
export type Question = NoulQuestion | ChoiceQuestion;

/**
 * One call to a model: the model, the snippets and context texts, and the questions keyed by id
 * that refer to them.
 */
export interface DecisionRequest {
  readonly model: string;
  readonly state: {
    readonly snippets: Readonly<Record<string, string>>;
    readonly contexts?: Readonly<Record<string, string>>;
  };
  readonly questions: Readonly<Record<string, Question>>;
}

/** Model reply to a yes-or-no question with the probability of yes. */
export interface NoulAnswer {
  readonly type: "noul";
  readonly noul: number;
}

/** Model reply to a label question with the chosen label and optional probabilities per label. */
export interface ChoiceAnswer {
  readonly type: "choice";
  readonly choice: string;
  readonly probabilities?: Readonly<Record<string, number>> | undefined;
}

/** Either kind of model reply. */
export type Answer = NoulAnswer | ChoiceAnswer;

/** Replies of a model keyed by question id. */
export type Answers = Readonly<Record<string, Answer>>;

/** What a model returned for a request: the model that answered and its replies. */
export interface DecisionResponse {
  readonly model: string;
  readonly answers: Answers;
}

/** Outcome of a provider call: a response, possibly from cache, or the reason it failed. */
export type DecideResult =
  | { readonly ok: true; readonly response: DecisionResponse; readonly cached?: boolean }
  | { readonly ok: false; readonly reason: string };

/** Request handed to a provider together with its time limit. */
export interface DecideInput {
  readonly request: DecisionRequest;
  readonly timeoutMs: number;
}

/**
 * Backend that answers requests for the models it matches, naming the environment variables it
 * needs and deciding one or many requests.
 */
export interface DecisionProvider {
  readonly name: string;
  readonly requiredEnv: readonly string[];
  readonly models: RegExp;
  readonly decide: (input: DecideInput) => DecideResult;
  readonly decideAll: (inputs: readonly DecideInput[]) => readonly DecideResult[];
}

/**
 * Configuration given to create a plugin: its rules, an optional plugin name and the shared
 * options.
 */
export interface DecisionPluginSetup extends DecisionOptions {
  readonly name?: string;
  readonly rules: readonly DecisionRule[];
}

/** oxlint plugin object built from the setup, with its name and the rule modules oxlint loads. */
export interface DecisionPlugin {
  readonly meta: { readonly name: string };
  readonly rules: Readonly<Record<string, object>>;
}

/**
 * Model chosen for a rule paired with the provider that serves it and the id used for its cache and
 * results.
 */
export interface ModelRef {
  readonly id: string;
  readonly provider: DecisionProvider;
  readonly model: string;
}

/**
 * Rule after defaults are filled in, carrying its resolved models and a definite answer setting.
 */
export interface ResolvedRule extends DecisionRule {
  readonly models: readonly ModelRef[];
  readonly answer: RuleAnswer;
}

/** Plugin options after defaults are filled in, with every rule resolved. */
export interface ResolvedOptions {
  readonly ci: CiBehavior;
  readonly timeoutMs: number;
  readonly maxSnippetChars: number;
  readonly explain: ExplainSetting;
  readonly rules: readonly ResolvedRule[];
}

/**
 * Part of a match needed to build a model question: the rule's question settings, the snippet,
 * whether it was cut and its context.
 */
export interface RequestMatch {
  readonly rule: Pick<ResolvedRule, "question" | "location" | "answer">;
  readonly snippet: string;
  readonly truncated: boolean;
  readonly context?: string;
}

/**
 * Code a rule matched, with the resolved rule and where to report it, waiting for the model's
 * verdict.
 */
export interface Match extends RequestMatch {
  readonly rule: ResolvedRule;
  readonly loc: Location;
}

/** Label the model settled on for a question and how probable it said that label is. */
export interface Verdict {
  readonly answer: string;
  readonly probability: number;
}

/**
 * Results of one model for a file: verdicts by question, the raw answers, and whether every
 * question was answered.
 */
export interface Verdicts {
  readonly model: string;
  readonly results: Readonly<Record<string, Verdict>>;
  readonly answers: Answers;
  readonly complete: boolean;
}

/**
 * First and last line of a span of source, used when the model locates a problem inside a snippet.
 */
export interface LineRange {
  readonly start: number;
  readonly end: number;
}

/**
 * Minimal shape of an oxlint AST node that the plugin reads: type, range, location, parent and the
 * fields used to find names.
 */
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
