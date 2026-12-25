import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Function as Fn, Number as Num, Option, Record as Rec, pipe } from "effect";

import { ALONE, questionAt } from "./asks.ts";
import type { Ask, Question } from "./types.ts";

/** @hime5 oxlint-plugin-decision.wire.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 oxlint-plugin-decision.wire.max-questions */
const MAX_QUESTIONS = 64;

/** @hime5 oxlint-plugin-decision.wire.max-state-chars */
const MAX_STATE_CHARS = 80_000;

/** @hime5 oxlint-plugin-decision.wire.max-request-chars */
const MAX_REQUEST_CHARS = 160_000;

/** @hime5 oxlint-plugin-decision.wire.nothing */
const NOTHING = 0;

/** @hime5 oxlint-plugin-decision.wire.no-context */
const NO_CONTEXT = "-";

/** @hime5 oxlint-plugin-decision.wire.wire-request */
export interface WireRequest {
  readonly model: string;
  readonly state: {
    readonly snippets: Readonly<Record<string, string>>;
    readonly contexts?: Readonly<Record<string, string>>;
  };
  readonly questions: Readonly<Record<string, Question>>;
}

export interface Wire<Asked extends Ask = Ask> {
  readonly request: WireRequest;
  readonly asked: Readonly<Record<string, Asked>>;
}

/** @hime5 oxlint-plugin-decision.wire.refs-by-text */
type RefsByText = ReadonlyMap<string, string>;

const refsFor = (prefix: string, texts: readonly string[]): RefsByText => {
  const refs = pipe(
    [...new Set(texts)],
    Arr.map((text, index) => [text, `${prefix}${String(index)}`] as const),
  );
  return new Map(refs);
};

const textsByRef = (refs: RefsByText): Readonly<Record<string, string>> =>
  Rec.fromEntries(
    pipe(
      Arr.fromIterable(refs),
      Arr.map(([text, ref]) => [ref, text]),
    ),
  );

const contextsIn = (asks: readonly Ask[]): readonly string[] =>
  pipe(
    asks,
    Arr.flatMap(({ context }) => pipe(Option.fromUndefinedOr(context), Option.toArray)),
  );

/** @hime5 oxlint-plugin-decision.wire.sources */
interface Sources {
  readonly snippets: RefsByText;
  readonly contexts: RefsByText;
}

const sourcesOf = (asks: readonly Ask[]): Sources => ({
  snippets: refsFor(
    "s",
    pipe(
      asks,
      Arr.map(({ snippet }) => snippet),
    ),
  ),
  contexts: refsFor("c", contextsIn(asks)),
});

const refOf = (refs: RefsByText, text: string | undefined): string =>
  Option.fromUndefinedOr(text).pipe(
    Option.flatMap((known) => Option.fromUndefinedOr(refs.get(known))),
    Option.getOrElse(() => NO_CONTEXT),
  );

const stateOf = ({ snippets, contexts }: Sources): WireRequest["state"] => {
  if (contexts.size === NOTHING) {
    return { snippets: textsByRef(snippets) };
  }
  return { snippets: textsByRef(snippets), contexts: textsByRef(contexts) };
};

/** @hime5 oxlint-plugin-decision.wire.suffixes */
const SUFFIXES = { verdict: "", line: "_location" } as const satisfies Record<
  Ask["about"]["kind"],
  string
>;

const idFor = (ref: string, nth: number, { about }: Ask): string => {
  if (nth === NOTHING) {
    return `${ref}${SUFFIXES[about.kind]}`;
  }
  return `${ref}_${String(Num.increment(nth))}${SUFFIXES[about.kind]}`;
};

const namedAsks = <Asked extends Ask>(
  asks: readonly Asked[],
  { snippets }: Sources,
): readonly (readonly [string, Asked])[] => {
  const seen = new Map<string, number>();
  return pipe(
    asks,
    Arr.map((ask) => {
      const ref = refOf(snippets, ask.snippet);
      const group = `${ref}${SUFFIXES[ask.about.kind]}`;
      const nth = seen.get(group) ?? NOTHING;
      seen.set(group, Num.increment(nth));
      return [idFor(ref, nth, ask), ask] as const;
    }),
  );
};

const wireOf = <Asked extends Ask>(model: string, asks: readonly Asked[]): Wire<Asked> => {
  const sources = sourcesOf(asks);
  const named = namedAsks(asks, sources);
  return {
    request: {
      model,
      state: stateOf(sources),
      questions: Rec.fromEntries(
        pipe(
          named,
          Arr.map(([id, ask]) => [
            id,
            questionAt(ask, {
              snippet: refOf(sources.snippets, ask.snippet),
              context: refOf(sources.contexts, ask.context),
            }),
          ]),
        ),
      ),
    },
    asked: Rec.fromEntries(named),
  };
};

interface Load<Asked extends Ask> {
  readonly asks: readonly Asked[];
  readonly snippets: ReadonlySet<string>;
  readonly contexts: ReadonlySet<string>;
  readonly stateChars: number;
  readonly questionChars: number;
}

const freshIn = (known: ReadonlySet<string>, texts: readonly string[]): readonly string[] =>
  pipe(
    texts,
    Arr.filter((text) => !known.has(text)),
  );

const charsIn = (texts: readonly string[]): number =>
  pipe(
    texts,
    Arr.map((text) => text.length),
    Num.sumAll,
  );

const loadWith = <Asked extends Ask>(load: Load<Asked>, ask: Asked): Load<Asked> => {
  const snippets = freshIn(load.snippets, [ask.snippet]);
  const contexts = freshIn(load.contexts, contextsIn([ask]));
  return {
    asks: Arr.append(load.asks, ask),
    snippets: new Set([...load.snippets, ...snippets]),
    contexts: new Set([...load.contexts, ...contexts]),
    stateChars: load.stateChars + charsIn(snippets) + charsIn(contexts),
    questionChars: load.questionChars + toJson(questionAt(ask, ALONE)).length,
  };
};

const isOverfull = ({ asks, stateChars, questionChars }: Load<Ask>): boolean =>
  asks.length > MAX_QUESTIONS ||
  stateChars > MAX_STATE_CHARS ||
  stateChars + questionChars > MAX_REQUEST_CHARS;

const packed = <Asked extends Ask>(asks: readonly Asked[]): readonly (readonly Asked[])[] => {
  const empty: Load<Asked> = {
    asks: [],
    snippets: new Set(),
    contexts: new Set(),
    stateChars: NOTHING,
    questionChars: NOTHING,
  };
  const full: (readonly Asked[])[] = [];
  let load = empty;
  for (const ask of asks) {
    const next = loadWith(load, ask);
    if (isOverfull(next) && Arr.isReadonlyArrayNonEmpty(load.asks)) {
      full.push(load.asks);
      load = loadWith(empty, ask);
    } else {
      load = next;
    }
  }
  return pipe([...full, load.asks], Arr.filter(Arr.isReadonlyArrayNonEmpty));
};

const bySnippet = <Asked extends Ask>(asks: readonly Asked[]): readonly (readonly Asked[])[] => {
  const { snippets, contexts } = sourcesOf(asks);
  return Rec.values(
    Arr.groupBy(
      asks,
      ({ snippet, context }) => `${refOf(snippets, snippet)}/${refOf(contexts, context)}`,
    ),
  );
};

/** @hime5 oxlint-plugin-decision.wire.wires */
export interface Wires {
  <Asked extends Ask>(asks: readonly Asked[]): (model: string) => readonly Wire<Asked>[];
  <Asked extends Ask>(model: string, asks: readonly Asked[]): readonly Wire<Asked>[];
}

export const fileWires: Wires = Fn.dual(
  DATA_FIRST_ARITY,
  <Asked extends Ask>(model: string, asks: readonly Asked[]): readonly Wire<Asked>[] =>
    pipe(
      bySnippet(asks),
      Arr.flatten,
      packed,
      Arr.map((some) => wireOf(model, some)),
    ),
);

export const snippetWires: Wires = Fn.dual(
  DATA_FIRST_ARITY,
  <Asked extends Ask>(model: string, asks: readonly Asked[]): readonly Wire<Asked>[] =>
    pipe(
      bySnippet(asks),
      Arr.flatMap((some) => Arr.chunksOf(some, MAX_QUESTIONS)),
      Arr.map((some) => wireOf(model, some)),
    ),
);
