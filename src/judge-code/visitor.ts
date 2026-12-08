import type { Context, VisitorWithHooks } from "@oxlint/plugins";
import { Array as Arr, Option, Predicate, Record as Rec, pipe, Function as Fn } from "effect";

import {
  commentedSnippetOf,
  contextOf,
  lacksComment,
  isSelected,
  REPORT_LOC,
  TARGET_NODE_TYPES,
  snippetNodeFor,
  optionsError,
  truncateSnippet,
  missingEnvOf,
  failsInCi,
  nowMs,
  warnOnce,
} from "#/decision/index.ts";
import type {
  AstNode,
  Match,
  ModelRef,
  ResolvedOptions,
  ResolvedRule,
  SelectedNode,
  Target,
} from "#/decision/index.ts";

import { reportModels } from "./report.ts";
import type { ModelPass } from "./report.ts";

/**
 * Argument count at which the dual functions here are called data-first.
 * @hime5 oxlint-plugin-decision.visitor.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * What the decision rules gathered from one file: options, each rule's lint context and resolved
 * rule, and the matches to ask about.
 */
export interface Collected {
  readonly options: ResolvedOptions;
  readonly contexts: Readonly<Record<string, Context>>;
  readonly rules: Readonly<Record<string, ResolvedRule>>;
  readonly matches: readonly Match[];
}

/**
 * Mutable state of the file being linted that all decision rules share, tracking how many rules
 * have exited it.
 */
export interface FileBatch extends Collected {
  readonly contexts: Record<string, Context>;
  readonly rules: Record<string, ResolvedRule>;
  readonly matches: Match[];
  exiting: boolean;
  exits: number;
}

/** A rule's view of the shared file batch together with its rule as overridden by its options. */
export interface RuleFile {
  readonly batch: FileBatch;
  readonly rule: ResolvedRule;
}

/**
 * Lets every decision rule join the batch of the current file and signal when it leaves, so the
 * models are asked once per file.
 */
export interface SharedFile {
  readonly join: (context: Context, id: string) => RuleFile;
  readonly leave: () => void;
}

/** Resolves the plugin options from the linter's shared settings. */
export type OptionsFor = (settings: Readonly<Record<string, unknown>>) => ResolvedOptions;

/** Applies a rule's own config options to its resolved definition. */
export type RuleFor = (rule: ResolvedRule, options: unknown) => ResolvedRule;

/**
 * Providers whose missing environment variables already failed a CI run, so the error is thrown
 * only once per provider.
 * @hime5 oxlint-plugin-decision.visitor.raised-missing
 */
const raisedMissing = new Set<string>();

/**
 * Tells whether a model's provider has its environment variables, warning locally or failing in CI
 * when it does not.
 */
const isAvailable = (options: ResolvedOptions, { provider }: ModelRef): boolean => {
  const missingNames = missingEnvOf(provider);
  if (Arr.isReadonlyArrayEmpty(missingNames)) {
    return true;
  }
  const missing = pipe(missingNames, Arr.join(", "));
  if (!failsInCi(options)) {
    warnOnce(`missing:${provider.name}`, `${missing} is not set, skipping ${provider.name} models`);
  } else if (!raisedMissing.has(provider.name)) {
    raisedMissing.add(provider.name);
    throw optionsError(`${missing} is not set`);
  }
  return false;
};

/** The distinct models the batch's rules use whose providers can be reached. */
const availableModels = (batch: Collected): readonly ModelRef[] => {
  const models = pipe(
    Rec.values(batch.rules),
    Arr.flatMap((rule) => rule.models),
    Arr.map((model) => [model.id, model] as const),
  );
  return pipe(
    Arr.fromIterable(new Map(models).values()),
    Arr.filter((model) => isAvailable(batch.options, model)),
  );
};

/** Source text of a node, or the whole file for the program node. */
const snippetOf = (context: Context, node: AstNode): string => {
  if (node.type === "Program") {
    return context.sourceCode.text;
  }
  return context.sourceCode.getText(node);
};

/** Source text of the node that names a target, such as a whole declaration for its identifier. */
const namedSnippetOf = (context: Context, node: AstNode): string => {
  const named = snippetNodeFor(node);
  if (named === node) {
    return snippetOf(context, node);
  }
  return context.sourceCode.getText(named);
};

/**
 * Builds the match sent to the models for a selected node, with its snippet, surrounding context
 * and report location.
 */
const matchOf = (
  context: Context,
  node: AstNode,
  { rule, options }: { readonly rule: ResolvedRule; readonly options: ResolvedOptions },
): Match => {
  const text = Option.getOrElse(commentedSnippetOf(context, node, rule), () =>
    namedSnippetOf(context, node),
  );
  const surrounding = contextOf(context, node, rule.context ?? { scope: "node" });
  return {
    ...Option.match(surrounding, { onNone: () => ({}), onSome: (value) => ({ context: value }) }),
    rule,
    loc: REPORT_LOC[rule.target](node, snippetOf(context, node)),
    snippet: truncateSnippet(text, options.maxSnippetChars),
    truncated: text.length > options.maxSnippetChars,
  };
};

/** Lint context a rule registered for the current file, used to report its findings. */
const contextOfRule = (batch: Collected, id: string): Context =>
  Option.getOrThrow(Option.fromUndefinedOr(batch.contexts[id]));

/** Groups the file's matches by available model and sends each model one pass of questions. */
const finish = (batch: Collected): void => {
  const [first] = Rec.values(batch.contexts);
  if (Predicate.isUndefined(first)) {
    return;
  }
  const deadline = nowMs() + batch.options.timeoutMs;
  const passes = pipe(
    availableModels(batch),
    Arr.flatMap((model): readonly ModelPass[] => {
      const matches = pipe(
        batch.matches,
        Arr.filter(({ rule }) =>
          pipe(
            rule.models,
            Arr.some(({ id }) => id === model.id),
          ),
        ),
      );
      return Arr.match(matches, {
        onEmpty: () => [],
        onNonEmpty: (some) => [
          {
            contextOf: (match) => contextOfRule(batch, match.rule.id),
            filename: first.filename,
            options: batch.options,
            model,
            matches: some,
            deadline,
          },
        ],
      });
    }),
  );
  reportModels(passes);
};

/** Finds a rule's resolved definition among the configured options by id. */
const ruleIn = (batch: Collected, id: string): ResolvedRule =>
  Option.getOrThrow(Arr.findFirst(batch.options.rules, (rule) => rule.id === id));

/**
 * Creates the per-file batch that decision rules join on entering a file and that asks the models
 * after the first rule leaves it.
 */
export const sharedFile: {
  (ruleFor: RuleFor): (optionsFor: OptionsFor) => SharedFile;
  (optionsFor: OptionsFor, ruleFor: RuleFor): SharedFile;
} = Fn.dual(DATA_FIRST_ARITY, (optionsFor: OptionsFor, ruleFor: RuleFor): SharedFile => {
  let current: Option.Option<FileBatch> = Option.none();
  const start = (context: Context): FileBatch => {
    const batch: FileBatch = {
      options: optionsFor(context.settings),
      contexts: {},
      rules: {},
      matches: [],
      exiting: false,
      exits: 0,
    };
    current = Option.some(batch);
    return batch;
  };
  return {
    join: (context, id): RuleFile => {
      const batch = Option.match(current, {
        onNone: () => start(context),
        onSome: (open) => {
          if (open.exiting) {
            return start(context);
          }
          return open;
        },
      });
      const [options] = context.options;
      const rule = ruleFor(ruleIn(batch, id), options);
      batch.contexts[id] = context;
      batch.rules[id] = rule;
      return { batch, rule };
    },
    leave: (): void => {
      if (Option.isNone(current)) {
        return;
      }
      const batch = current.value;
      batch.exits += 1;
      if (batch.exits >= Rec.keys(batch.contexts).length) {
        current = Option.none();
      }
      if (!batch.exiting) {
        batch.exiting = true;
        finish(batch);
      }
    },
  };
});

/** An AST node a decision rule visits, carrying the fields selection checks read. */
type Visited = SelectedNode & AstNode;

/** Tells whether a node falls outside a rule's selector or lacks the comment the rule requires. */
const isSkipped = (context: Context, node: Visited, rule: ResolvedRule): boolean =>
  !isSelected(context, node, rule) || lacksComment(context, node, rule);

/** A rule's id and the kind of syntax it inspects. */
export interface RuleTarget {
  readonly id: string;
  readonly target: Target;
}

/**
 * Builds the oxlint visitor of a decision rule, collecting matches on its target nodes and joining
 * and leaving the shared file batch.
 */
export const visitorFor: {
  (rule: RuleTarget): (shared: SharedFile) => (context: Context) => VisitorWithHooks;
  (shared: SharedFile, rule: RuleTarget): (context: Context) => VisitorWithHooks;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (shared: SharedFile, { id, target }: RuleTarget) =>
    (context: Context): VisitorWithHooks => {
      let file: Option.Option<RuleFile> = Option.none();

      const collect = (node: Visited): void => {
        if (Option.isNone(file)) {
          return;
        }
        const { batch, rule } = file.value;
        if (isSkipped(context, node, rule)) {
          return;
        }
        batch.matches.push(matchOf(context, node, { rule, options: batch.options }));
      };

      const nodeTypes: readonly string[] = TARGET_NODE_TYPES[target];

      return {
        ...Rec.fromEntries(
          pipe(
            nodeTypes,
            Arr.map((type) => [type, collect]),
          ),
        ),
        Program: (node: Visited): void => {
          file = Option.some(shared.join(context, id));
          if (target === "file") {
            collect(node);
          }
        },
        "Program:exit": (): void => {
          file = Option.none();
          shared.leave();
        },
      };
    },
);
