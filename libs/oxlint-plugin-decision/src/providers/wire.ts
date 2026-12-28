import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Number as Num, Option, Record as Rec, pipe } from "effect";

import { questionAt, questionIdAt } from "#/ask/index.ts";
import type { Ask } from "#/ask/index.ts";

/** @hime5 oxlint-plugin-decision.wire.max-questions */
const MAX_QUESTIONS = 64;

/** @hime5 oxlint-plugin-decision.wire.fewest-bytes-per-token */
const FEWEST_BYTES_PER_TOKEN = 2;

/** @hime5 oxlint-plugin-decision.wire.no-context */
const NO_CONTEXT = "-";

/** @hime5 oxlint-plugin-decision.wire.wire-request */
export interface WireRequest {
  readonly state: {
    readonly snippets: Readonly<Record<string, string>>;
    readonly contexts?: Readonly<Record<string, string>>;
  };
  readonly questions: Readonly<Record<string, ReturnType<typeof questionAt>>>;
}

export interface Wire<Asked extends Ask = Ask> {
  readonly request: WireRequest;
  readonly asked: Readonly<Record<string, Asked>>;
  readonly bytes: number;
  readonly fits: boolean;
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

const wireOf = <Asked extends Ask>(
  asks: readonly Asked[],
): Pick<Wire<Asked>, "asked" | "request"> => {
  const sources = sourcesOf(asks);
  const named = namedAsks(asks, sources);
  return {
    request: {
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

/** @hime5 oxlint-plugin-decision.wire.sized-text */
interface SizedText {
  readonly bytes: number;
}

interface SizedAsk<Asked extends Ask> {
  readonly ask: Asked;
  readonly texts: readonly SizedText[];
  readonly questionBytes: number;
}

/** @hime5 oxlint-plugin-decision.wire.sized-of */
type SizedOf = <Asked extends Ask>(ask: Asked) => SizedAsk<Asked>;

const bytesIn = (value: unknown): number => new TextEncoder().encode(toJson(value)).length;

const textSizes = (): ((text: string) => SizedText) => {
  const sizes = new Map<string, SizedText>();
  return (text) => sizes.getOrInsertComputed(text, () => ({ bytes: bytesIn(text) }));
};

const measuringOnce = (): SizedOf => {
  const snippetSize = textSizes();
  const contextSize = textSizes();
  return (ask) => ({
    ask,
    texts: [snippetSize(ask.snippet), ...pipe(contextsIn([ask]), Arr.map(contextSize))],
    questionBytes: bytesIn(questionAt(ask)),
  });
};

interface Load<Asked extends Ask> {
  readonly asks: readonly Asked[];
  readonly texts: ReadonlySet<SizedText>;
  readonly bytes: number;
}

const loadWith = <Asked extends Ask>(
  load: Load<Asked>,
  { ask, texts, questionBytes }: SizedAsk<Asked>,
): Load<Asked> => {
  const fresh = pipe(
    texts,
    Arr.filter((text) => !load.texts.has(text)),
  );
  const freshBytes = pipe(
    fresh,
    Arr.map(({ bytes }) => bytes),
  );
  return {
    asks: Arr.append(load.asks, ask),
    texts: new Set([...load.texts, ...fresh]),
    bytes: Num.sumAll([load.bytes, questionBytes, ...freshBytes]),
  };
};

const isOverfull = (load: Load<Ask>, maxBytes: number): boolean =>
  load.asks.length > MAX_QUESTIONS || load.bytes > maxBytes;

const packed = <Asked extends Ask>(
  asks: readonly SizedAsk<Asked>[],
  maxBytes: number,
): readonly Load<Asked>[] => {
  const empty: Load<Asked> = { asks: [], texts: new Set(), bytes: 0 };
  const full: Load<Asked>[] = [];
  let load = empty;
  for (const ask of asks) {
    const next = loadWith(load, ask);
    if (isOverfull(next, maxBytes) && Arr.isReadonlyArrayNonEmpty(load.asks)) {
      full.push(load);
      load = loadWith(empty, ask);
    } else {
      load = next;
    }
  }
  return pipe(
    [...full, load],
    Arr.filter((one) => Arr.isReadonlyArrayNonEmpty(one.asks)),
  );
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

/** @hime5 oxlint-plugin-decision.wire.groups */
type Groups = <Asked extends Ask>(
  sameSnippet: readonly (readonly Asked[])[],
) => readonly (readonly Asked[])[];

/** @hime5 oxlint-plugin-decision.wire.wires-of */
type WiresOf = <Asked extends Ask>(
  windowTokens: number,
  asks: readonly Asked[],
) => readonly Wire<Asked>[];

const wiresIn =
  (groups: Groups): WiresOf =>
  (windowTokens, asks) => {
    const maxBytes = windowTokens * FEWEST_BYTES_PER_TOKEN;
    const sizedOf = measuringOnce();
    return pipe(
      groups(bySnippet(asks)),
      Arr.flatMap((some) => packed(pipe(some, Arr.map(sizedOf)), maxBytes)),
      Arr.map((load) => ({
        ...wireOf(load.asks),
        bytes: load.bytes,
        fits: load.bytes <= maxBytes,
      })),
    );
  };

export const fileWires = wiresIn((sameSnippet) => [Arr.flatten(sameSnippet)]);

export const snippetWires = wiresIn((sameSnippet) => sameSnippet);
