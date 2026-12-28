import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Number as Num, Option, Record as Rec, pipe } from "effect";

import { questionAt, questionIdAt } from "#/ask/index.ts";
import type { Ask } from "#/ask/index.ts";

/** @hime5 oxlint-plugin-decision.wire.max-questions */
const MAX_QUESTIONS = 64;

/** @hime5 oxlint-plugin-decision.wire.max-state-chars */
const MAX_STATE_CHARS = 80_000;

/** @hime5 oxlint-plugin-decision.wire.max-request-chars */
const MAX_REQUEST_CHARS = 160_000;

/** @hime5 oxlint-plugin-decision.wire.one */
const ONE = 1;

/** @hime5 oxlint-plugin-decision.wire.no-context */
const NO_CONTEXT = "-";

/** @hime5 oxlint-plugin-decision.wire.wire-request */
export interface WireRequest {
  readonly model: string;
  readonly state: {
    readonly snippets: Readonly<Record<string, string>>;
    readonly contexts?: Readonly<Record<string, string>>;
  };
  readonly questions: Readonly<Record<string, ReturnType<typeof questionAt>>>;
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
  const state = { snippets: textsByRef(snippets) };
  const contextTexts = textsByRef(contexts);
  if (Rec.isEmptyReadonlyRecord(contextTexts)) {
    return state;
  }
  return { ...state, contexts: contextTexts };
};

const namedAsks = <Asked extends Ask>(
  asks: readonly Asked[],
  { snippets }: Sources,
): readonly (readonly [string, Asked])[] => {
  const named = new Map<string, Asked[]>();
  return pipe(
    asks,
    Arr.map((ask): readonly [string, Asked] => {
      const ref = refOf(snippets, ask.snippet);
      const id = questionIdAt(ask, ref);
      const same = named.getOrInsertComputed(id, () => []);
      const isRepeated = Arr.isReadonlyArrayNonEmpty(same);
      same.push(ask);
      if (isRepeated) {
        return [questionIdAt(ask, `${ref}_${String(same.length)}`), ask];
      }
      return [id, ask];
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
  readonly snippetChars: number;
  readonly contextChars: number;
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

const isLongText = ({ length }: string): boolean => length > MAX_STATE_CHARS;

const isOneLongText = (texts: ReadonlySet<string>): boolean =>
  texts.size === ONE && pipe([...texts], Arr.every(isLongText));

export const sharesLongContext = (asks: readonly Ask[]): boolean =>
  isOneLongText(new Set(contextsIn(asks)));

export const stateCharsOf = ({ snippets, contexts = {} }: WireRequest["state"]): number =>
  charsIn(Rec.values(snippets)) + charsIn(Rec.values(contexts));

const loadWith = <Asked extends Ask>(load: Load<Asked>, ask: Asked): Load<Asked> => {
  const snippets = freshIn(load.snippets, [ask.snippet]);
  const contexts = freshIn(load.contexts, contextsIn([ask]));
  return {
    asks: Arr.append(load.asks, ask),
    snippets: new Set([...load.snippets, ...snippets]),
    contexts: new Set([...load.contexts, ...contexts]),
    snippetChars: load.snippetChars + charsIn(snippets),
    contextChars: load.contextChars + charsIn(contexts),
    questionChars: load.questionChars + toJson(questionAt(ask)).length,
  };
};

const splittableStateChars = ({ contexts, snippetChars, contextChars }: Load<Ask>): number => {
  if (isOneLongText(contexts)) {
    return snippetChars;
  }
  return snippetChars + contextChars;
};

const isOverfull = (load: Load<Ask>): boolean => {
  const stateChars = splittableStateChars(load);
  return (
    load.asks.length > MAX_QUESTIONS ||
    stateChars > MAX_STATE_CHARS ||
    stateChars + load.questionChars > MAX_REQUEST_CHARS
  );
};

const packed = <Asked extends Ask>(asks: readonly Asked[]): readonly (readonly Asked[])[] => {
  const empty: Load<Asked> = {
    asks: [],
    snippets: new Set(),
    contexts: new Set(),
    snippetChars: 0,
    contextChars: 0,
    questionChars: 0,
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

/** @hime5 oxlint-plugin-decision.wire.batches */
type Batches = <Asked extends Ask>(
  sameSnippet: readonly (readonly Asked[])[],
) => readonly (readonly Asked[])[];

/** @hime5 oxlint-plugin-decision.wire.wires-of */
type WiresOf = <Asked extends Ask>(model: string, asks: readonly Asked[]) => readonly Wire<Asked>[];

const wiresIn =
  (batches: Batches): WiresOf =>
  (model, asks) =>
    pipe(
      batches(bySnippet(asks)),
      Arr.map((some) => wireOf(model, some)),
    );

export const fileWires = wiresIn((sameSnippet) => packed(Arr.flatten(sameSnippet)));

export const snippetWires = wiresIn((sameSnippet) =>
  pipe(
    sameSnippet,
    Arr.flatMap((some) => Arr.chunksOf(some, MAX_QUESTIONS)),
  ),
);
