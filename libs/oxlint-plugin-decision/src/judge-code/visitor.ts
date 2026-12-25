import type { Context, VisitorWithHooks } from "@oxlint/plugins";
import {
  Array as Arr,
  Function as Fn,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import {
  contextOf,
  isSelected,
  isSwitchedOff,
  unsetEnvOf,
  snippetTextOf,
  SWITCHED_OFF_NOTICE,
  REPORT_LOC,
  TARGET_NODE_TYPES,
  truncateSnippet,
  missingEnvOf,
  failsInCi,
  OFF_IN_CI,
  offInCi,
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
import { finishAsking, startAsking } from "#/settle-asks/index.ts";

import type { ModelPass } from "./judge-matches.ts";
import { failForUnanswered, reportModels } from "./report.ts";

/** @hime5 oxlint-plugin-decision.visitor.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 oxlint-plugin-decision.visitor.file-start */
const FILE_START = { start: { line: 1, column: 0 }, end: { line: 1, column: 0 } } as const;

/** @hime5 oxlint-plugin-decision.visitor.file-batch */
export interface FileBatch {
  readonly options: ResolvedOptions;
  readonly contexts: Readonly<Record<string, Context>>;
  readonly rules: Readonly<Record<string, ResolvedRule>>;
  readonly matches: readonly Match[];
}

/** @hime5 oxlint-plugin-decision.visitor.open-batch */
export interface OpenBatch extends FileBatch {
  readonly contexts: Record<string, Context>;
  readonly rules: Record<string, ResolvedRule>;
  readonly matches: Match[];
}

/** @hime5 oxlint-plugin-decision.visitor.rule-file */
export interface RuleFile {
  readonly batch: OpenBatch;
  readonly rule: ResolvedRule;
}

/** @hime5 oxlint-plugin-decision.visitor.shared-file */
export interface SharedFile {
  readonly join: (context: Context, id: string) => RuleFile;
  readonly finish: () => void;
  readonly drop: () => void;
}

/** @hime5 oxlint-plugin-decision.visitor.options-for */
export type OptionsFor = (settings: Readonly<Record<string, unknown>>) => ResolvedOptions;

/** @hime5 oxlint-plugin-decision.visitor.rule-for */
export type RuleFor = (rule: ResolvedRule, options: unknown) => ResolvedRule;

/** @hime5 oxlint-plugin-decision.visitor.raised-missing */
const raisedMissing = new Set<string>();

const asks = ({ models }: ResolvedRule, model: ModelRef): boolean =>
  pipe(
    models,
    Arr.some(({ id }) => id === model.id),
  );

const contextFor = ({ contexts, rules }: FileBatch, model: ModelRef): Option.Option<Context> =>
  pipe(
    Rec.values(rules),
    Arr.findFirst((rule) => asks(rule, model)),
    Option.flatMap(({ id }) => Rec.get(contexts, id)),
  );

const isAvailable = (batch: FileBatch, model: ModelRef): boolean => {
  const { name } = model.provider;
  const missingNames = missingEnvOf(model.provider);
  if (Arr.isReadonlyArrayEmpty(missingNames)) {
    return true;
  }
  const reason = `${pipe(missingNames, Arr.join(", "))} is not set`;
  if (!failsInCi(batch.options)) {
    warnOnce(`missing:${name}`, `${reason}, skipping ${name} models`);
  } else if (!raisedMissing.has(name)) {
    raisedMissing.add(name);
    Option.map(contextFor(batch, model), (context) => {
      failForUnanswered({ context, loc: FILE_START, reason, questions: `the ${name}` });
    });
  }
  return false;
};

const availableModels = (batch: FileBatch): readonly ModelRef[] => {
  if (offInCi(batch.options)) {
    warnOnce("ci-off", OFF_IN_CI);
    return [];
  }
  const models = pipe(
    Rec.values(batch.rules),
    Arr.flatMap((rule) => rule.models),
    Arr.map((model) => [model.id, model] as const),
  );
  return pipe(
    Arr.fromIterable(new Map(models).values()),
    Arr.filter((model) => isAvailable(batch, model)),
  );
};

const placeOf = (
  { sourceCode }: Context,
  node: AstNode,
  rule: ResolvedRule,
): Pick<Match, "rule" | "loc"> => ({
  rule,
  loc: REPORT_LOC[rule.target](node, pipe(sourceCode.text, Str.slice(...node.range))),
});

const matchOf = (
  context: Context,
  node: AstNode,
  { rule, options }: { readonly rule: ResolvedRule; readonly options: ResolvedOptions },
): Option.Option<Match> =>
  Option.map(snippetTextOf(context, node, rule), (text) => ({
    ...placeOf(context, node, rule),
    ...Option.match(contextOf(context, node, rule.context ?? { scope: "node" }), {
      onNone: () => ({}),
      onSome: (value) => ({ context: value }),
    }),
    snippet: truncateSnippet(text, options.maxSnippetChars),
    truncated: text.length > options.maxSnippetChars,
  }));

const contextOfRule = (batch: FileBatch, id: string): Context =>
  Option.getOrThrow(Option.fromUndefinedOr(batch.contexts[id]));

const passesOf = (batch: FileBatch): readonly ModelPass[] =>
  pipe(
    availableModels(batch),
    Arr.map((model) => ({
      model,
      matches: pipe(
        batch.matches,
        Arr.filter(({ rule }) => asks(rule, model)),
      ),
    })),
    Arr.filter(({ matches }) => Arr.isReadonlyArrayNonEmpty(matches)),
  );

const reportBatch = (batch: FileBatch): void => {
  const [first] = Rec.values(batch.contexts);
  const passes = passesOf(batch);
  if (Predicate.isUndefined(first) || Arr.isReadonlyArrayEmpty(passes)) {
    return;
  }
  const asking = startAsking({ cwd: first.cwd, timeoutMs: batch.options.timeoutMs });
  const run = {
    contextOf: (match: Match): Context => contextOfRule(batch, match.rule.id),
    filename: first.filename,
    options: batch.options,
    asking,
  };
  reportModels(run, passes);
  finishAsking(asking);
};

const ruleIn = (batch: FileBatch, id: string): ResolvedRule =>
  Option.getOrThrow(Arr.findFirst(batch.options.rules, (rule) => rule.id === id));

export const sharedFile: {
  (ruleFor: RuleFor): (optionsFor: OptionsFor) => SharedFile;
  (optionsFor: OptionsFor, ruleFor: RuleFor): SharedFile;
} = Fn.dual(DATA_FIRST_ARITY, (optionsFor: OptionsFor, ruleFor: RuleFor): SharedFile => {
  let current: Option.Option<OpenBatch> = Option.none();
  const start = (context: Context): OpenBatch => {
    const batch: OpenBatch = {
      options: optionsFor(context.settings),
      contexts: {},
      rules: {},
      matches: [],
    };
    current = Option.some(batch);
    return batch;
  };
  const drop = (): void => {
    current = Option.none();
  };
  return {
    join: (context, id): RuleFile => {
      const batch = Option.getOrElse(current, () => start(context));
      const [options] = context.options;
      const rule = ruleFor(ruleIn(batch, id), options);
      batch.contexts[id] = context;
      batch.rules[id] = rule;
      return { batch, rule };
    },
    finish: (): void => {
      const finished = current;
      drop();
      pipe(finished, Option.map(reportBatch));
    },
    drop,
  };
});

/** @hime5 oxlint-plugin-decision.visitor.visited */
type Visited = SelectedNode & AstNode;

/** @hime5 oxlint-plugin-decision.visitor.rule-target */
export interface RuleTarget {
  readonly id: string;
  readonly target: Target;
  readonly env?: readonly string[];
}

export const visitorFor: {
  (rule: RuleTarget): (shared: SharedFile) => (context: Context) => VisitorWithHooks;
  (shared: SharedFile, rule: RuleTarget): (context: Context) => VisitorWithHooks;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (shared: SharedFile, { id, target, env = [] }: RuleTarget) =>
    (context: Context): VisitorWithHooks => {
      if (isSwitchedOff()) {
        warnOnce("switched-off", SWITCHED_OFF_NOTICE);
        return {};
      }
      if (Arr.isReadonlyArrayNonEmpty(unsetEnvOf(env))) {
        return {};
      }
      let file: Option.Option<RuleFile> = Option.none();

      const collect = (node: Visited): void => {
        if (Option.isNone(file)) {
          return;
        }
        const { batch, rule } = file.value;
        if (isSelected(context, node, rule)) {
          const found = matchOf(context, node, { rule, options: batch.options });
          batch.matches.push(...Option.toArray(found));
        }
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
          shared.finish();
        },
        after: (): void => {
          file = Option.none();
          shared.drop();
        },
      };
    },
);
