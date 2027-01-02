import { groupsOf, toJson } from "@r_masseater/quinvaro";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Number as Num, Option, Record as Rec, String as Str, pipe } from "effect";
import { array, boolean, constant, constantFrom, oneof, record } from "fast-check";

import type { Ask, questionAt } from "#/ask/index.ts";

import { fileWires, snippetWires } from "./wire.ts";
import type { Wire, WireRequest } from "./wire.ts";

type Question = ReturnType<typeof questionAt>;

/** @hime5 oxlint-plugin-decision.test.wire.runs */
const RUNS = 200;

/** @hime5 oxlint-plugin-decision.test.wire.lone-count */
const LONE_COUNT = 1;

/** @hime5 oxlint-plugin-decision.test.wire.start */
const START = 0;

/** @hime5 oxlint-plugin-decision.test.wire.replayed-seed */
const REPLAYED_SEED = 1;

/** @hime5 oxlint-plugin-decision.test.wire.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAYED_SEED];

/** @hime5 oxlint-plugin-decision.test.wire.window */
const WINDOW = 40_000;

/** @hime5 oxlint-plugin-decision.test.wire.most-asks */
const MOST_ASKS = 150;

/** @hime5 oxlint-plugin-decision.test.wire.limits */
const LIMITS = { questions: 64, bytes: 80_000 } as const;

/** @hime5 oxlint-plugin-decision.test.wire.wrapping-bytes */
const WRAPPING_BYTES = 10_000;

/** @hime5 oxlint-plugin-decision.test.wire.sizes */
const SIZES = { letter: 1, block: 700, file: 30_000, long: 90_000 };

/** @hime5 oxlint-plugin-decision.test.wire.letters */
const LETTERS: readonly string[] = ["a", "b", "c", "あ"];

/** @hime5 oxlint-plugin-decision.test.wire.long-question */
const LONG_QUESTION = 4000;

/** @hime5 oxlint-plugin-decision.test.wire.questions */
const QUESTIONS: readonly string[] = [
  "Is it risky?",
  "Is it slow?",
  Str.repeat(LONG_QUESTION)("q"),
];

/** @hime5 oxlint-plugin-decision.test.wire.snippet-ref */
const SNIPPET_REF = /(?:snippet "|numbered source in state\.snippets\.)(?<ref>\w+)/u;

/** @hime5 oxlint-plugin-decision.test.wire.context-ref */
const CONTEXT_REF = /state\.contexts\.(?<ref>\w+)/u;

/** @hime5 oxlint-plugin-decision.test.wire.planned-text */
interface PlannedText {
  readonly letter: string;
  readonly size: number;
}

/** @hime5 oxlint-plugin-decision.test.wire.planned-ask */
interface PlannedAsk {
  readonly snippet: PlannedText;
  readonly around?: PlannedText;
  readonly question: string;
  readonly located: boolean;
}

/** @hime5 oxlint-plugin-decision.test.wire.plan */
interface Plan {
  readonly asks: readonly PlannedAsk[];
  readonly perSnippet: boolean;
}

/** @hime5 oxlint-plugin-decision.test.wire.sent */
interface Sent {
  readonly snippets: readonly string[];
  readonly contexts: readonly string[];
  readonly reads: readonly string[];
  readonly answers: readonly string[];
  readonly questionBytes: number;
  readonly fits: boolean;
}

const textOf = ({ letter, size }: PlannedText): string => Str.repeat(size)(letter);

const askOf = ({ snippet, around, question, located }: PlannedAsk): Ask => ({
  snippet: textOf(snippet),
  ...pipe(
    Option.fromUndefinedOr(around),
    Option.match({ onNone: () => ({}), onSome: (text) => ({ context: textOf(text) }) }),
  ),
  about: Option.match(Option.liftPredicate(located, Boolean), {
    onNone: () => ({ kind: "verdict", question }) as const,
    onSome: () =>
      ({ kind: "line", question, locationQuestion: "Which line?", ranges: [] }) as const,
  }),
});

const nameOf = (text: string): string =>
  `${Str.slice(START, LONE_COUNT)(text)}${String(text.length)}`;

const namesOf = (texts: readonly string[]): readonly string[] => pipe(texts, Arr.map(nameOf));

const labelOf = ({ snippet, context, about }: Ask): string => {
  if (about.kind === "line") {
    return `${about.kind} ${nameOf(about.question)} ${nameOf(snippet)}`;
  }
  return `${about.kind} ${nameOf(about.question)} ${nameOf(snippet)} ${nameOf(context ?? "")}`;
};

const textAt = (
  texts: Readonly<Record<string, string>>,
  ref: RegExp,
  instructions: string,
): string =>
  groupsOf(ref)(instructions).pipe(
    Option.flatMap(({ ref: name = "" }) => Rec.get(texts, name)),
    Option.getOrElse(() => ""),
  );

const questionIn = (instructions: string): string =>
  pipe(
    QUESTIONS,
    Arr.findFirst((question) => Str.includes(question)(instructions)),
    Option.getOrElse(() => ""),
  );

const readBy =
  ({ state }: WireRequest) =>
  ({ type, instructions }: Question): string => {
    const snippet = nameOf(textAt(state.snippets, SNIPPET_REF, instructions));
    const question = nameOf(questionIn(instructions));
    if (type === "choice") {
      return `line ${question} ${snippet}`;
    }
    const context = nameOf(textAt(state.contexts ?? {}, CONTEXT_REF, instructions));
    return `verdict ${question} ${snippet} ${context}`;
  };

const bytesOf = (text: string): number => new TextEncoder().encode(text).length;

const sentIn = ({ request, asked, fits }: Wire): Sent => {
  const { snippets, contexts = {} } = request.state;
  const ids = Rec.keys(request.questions);
  return {
    snippets: namesOf(Rec.values(snippets)),
    contexts: namesOf(Rec.values(contexts)),
    reads: pipe(Rec.values(request.questions), Arr.map(readBy(request))),
    answers: pipe(
      ids,
      Arr.map((id) => Option.match(Rec.get(asked, id), { onNone: () => id, onSome: labelOf })),
    ),
    questionBytes: bytesOf(toJson(request.questions)),
    fits,
  };
};

const textBytesOf = (name: string): number =>
  bytesOf(Str.slice(START, LONE_COUNT)(name)) * Number(Str.slice(LONE_COUNT)(name));

const together = (requests: readonly Sent[]): Sent => ({
  snippets: Arr.dedupe(
    pipe(
      requests,
      Arr.flatMap(({ snippets }) => snippets),
    ),
  ),
  contexts: Arr.dedupe(
    pipe(
      requests,
      Arr.flatMap(({ contexts }) => contexts),
    ),
  ),
  reads: pipe(
    requests,
    Arr.flatMap(({ reads }) => reads),
  ),
  answers: pipe(
    requests,
    Arr.flatMap(({ answers }) => answers),
  ),
  questionBytes: Num.sumAll(
    pipe(
      requests,
      Arr.map(({ questionBytes }) => questionBytes),
    ),
  ),
  fits: pipe(
    requests,
    Arr.every(({ fits }) => fits),
  ),
});

const isWithinLimits = (sent: Sent, slack: number): boolean => {
  const stateBytes = pipe([...sent.snippets, ...sent.contexts], Arr.map(textBytesOf), Num.sumAll);
  return (
    sent.reads.length <= LIMITS.questions && stateBytes + sent.questionBytes <= LIMITS.bytes + slack
  );
};

const repeatsText = ({ snippets, contexts }: Sent): boolean =>
  Arr.dedupe(snippets).length < snippets.length || Arr.dedupe(contexts).length < contexts.length;

const isEmpty = ({ reads }: Sent): boolean => Arr.isReadonlyArrayEmpty(reads);

const isOverfull = (sent: Sent): boolean =>
  sent.reads.length > LONE_COUNT && !isWithinLimits(sent, WRAPPING_BYTES);

const isMisjudged = (sent: Sent): boolean => {
  if (sent.fits) {
    return !isWithinLimits(sent, WRAPPING_BYTES);
  }
  return isWithinLimits(sent, -WRAPPING_BYTES);
};

const isNeedless =
  (perSnippet: boolean) =>
  ([one, next]: readonly [Sent, Sent]): boolean => {
    const both = together([one, next]);
    const isApart =
      both.snippets.length > LONE_COUNT ||
      both.contexts.length > LONE_COUNT ||
      one.contexts.length !== next.contexts.length;
    return !(perSnippet && isApart) && isWithinLimits(both, -WRAPPING_BYTES);
  };

const sendsNeedless = (requests: readonly Sent[], perSnippet: boolean): boolean =>
  pipe(Arr.zip(requests, Arr.drop(requests, LONE_COUNT)), Arr.some(isNeedless(perSnippet)));

const isMixed = ({ snippets, contexts }: Sent): boolean =>
  snippets.length > LONE_COUNT || contexts.length > LONE_COUNT;

const wiresOf = ({ asks, perSnippet }: Plan): readonly Wire[] => {
  const all = pipe(asks, Arr.map(askOf));
  if (perSnippet) {
    return snippetWires(WINDOW, all);
  }
  return fileWires(WINDOW, all);
};

/** @hime5 oxlint-plugin-decision.test.wire.states */
const STATES = {
  fullFile: "64 short questions about a file",
  overfullFile: "more than 64 short questions about a file",
  fullSnippet: "64 short questions about a snippet",
  overfullSnippet: "more than 64 short questions about a snippet",
  bytes: "a few questions with too much code for one request",
  alone: "a question that is too long alone",
  nothing: "no question",
} as const;

const plannedTextsOf = ({ snippet, around }: PlannedAsk): readonly PlannedText[] => [
  snippet,
  ...Option.toArray(Option.fromUndefinedOr(around)),
];

const isShort = (ask: PlannedAsk): boolean =>
  ask.question.length < LONG_QUESTION &&
  pipe(
    plannedTextsOf(ask),
    Arr.every(({ size }) => size === SIZES.letter),
  );

const plannedBytesOf = (asks: readonly PlannedAsk[]): number => {
  const names = pipe(
    asks,
    Arr.flatMap(plannedTextsOf),
    Arr.map((text) => nameOf(textOf(text))),
  );
  return Num.sumAll(pipe(Arr.dedupe(names), Arr.map(textBytesOf)));
};

const isTooLong = (ask: PlannedAsk): boolean => plannedBytesOf([ask]) > LIMITS.bytes;

const groupsIn = ({ asks, perSnippet }: Plan): readonly (readonly PlannedAsk[])[] => {
  if (perSnippet) {
    const groups = Arr.groupBy(asks, (ask) =>
      pipe(
        plannedTextsOf(ask),
        Arr.map(({ letter, size }) => `${letter}${String(size)}`),
        Arr.join(" "),
      ),
    );
    return Rec.values(groups);
  }
  return [asks];
};

const statesIn = (plan: Plan): readonly string[] => {
  const { asks, perSnippet } = plan;
  const short = pipe(groupsIn(plan), Arr.filter(Arr.every(isShort)));
  const hasFull = pipe(
    short,
    Arr.some(({ length }) => length === LIMITS.questions),
  );
  const hasOverfull = pipe(
    short,
    Arr.some(({ length }) => length > LIMITS.questions),
  );
  const hasTooLong = pipe(asks, Arr.some(isTooLong));
  const entered = {
    [STATES.fullFile]: hasFull && !perSnippet,
    [STATES.overfullFile]: hasOverfull && !perSnippet,
    [STATES.fullSnippet]: hasFull && perSnippet,
    [STATES.overfullSnippet]: hasOverfull && perSnippet,
    [STATES.bytes]:
      !perSnippet &&
      !hasTooLong &&
      asks.length <= LIMITS.questions &&
      plannedBytesOf(asks) > LIMITS.bytes,
    [STATES.alone]: hasTooLong,
    [STATES.nothing]: Arr.isReadonlyArrayEmpty(asks),
  };
  return Rec.keys(pipe(entered, Rec.filter(Boolean)));
};

const shortAsks =
  (count: number, perSnippet: boolean) =>
  ({ asks }: Plan): Plan => ({
    perSnippet,
    asks: Arr.makeBy(count, (index) => ({
      snippet: { letter: "a", size: SIZES.letter },
      question: "Is it risky?",
      located: Option.exists(Arr.get(asks, index), ({ located }) => located),
    })),
  });

const fileAsksAbout = (texts: readonly PlannedText[]): Plan => ({
  perSnippet: false,
  asks: pipe(
    texts,
    Arr.map((snippet) => ({ snippet, question: "Is it risky?", located: false })),
  ),
});

/** @hime5 oxlint-plugin-decision.test.wire.about-files */
const aboutFiles = fileAsksAbout([
  { letter: "a", size: SIZES.file },
  { letter: "b", size: SIZES.file },
  { letter: "c", size: SIZES.file },
]);

/** @hime5 oxlint-plugin-decision.test.wire.about-long-file */
const aboutLongFile = fileAsksAbout([{ letter: "a", size: SIZES.long }]);

const valueAt = (observations: readonly Observation[], checkpoint: string): unknown =>
  pipe(
    observations,
    Arr.findFirst((observation) => observation.checkpoint === checkpoint),
    Option.map(({ value }) => value),
    Option.getOrUndefined,
  );

/** @hime5 oxlint-plugin-decision.test.wire.text-arbitrary */
const textArbitrary = record({
  letter: constantFrom(...LETTERS),
  size: constantFrom(...Rec.values(SIZES)),
});

/** @hime5 oxlint-plugin-decision.test.wire.short-text-arbitrary */
const shortTextArbitrary = record({
  letter: constantFrom(...LETTERS),
  size: constant(SIZES.letter),
});

/** @hime5 oxlint-plugin-decision.test.wire.ask-arbitrary */
const askArbitrary = record(
  {
    snippet: textArbitrary,
    around: textArbitrary,
    question: constantFrom(...QUESTIONS),
    located: boolean(),
  },
  { requiredKeys: ["snippet", "question", "located"] },
);

/** @hime5 oxlint-plugin-decision.test.wire.short-ask-arbitrary */
const shortAskArbitrary = record(
  {
    snippet: shortTextArbitrary,
    around: shortTextArbitrary,
    question: constantFrom("Is it risky?", "Is it slow?"),
    located: boolean(),
  },
  { requiredKeys: ["snippet", "question", "located"] },
);

/** @hime5 oxlint-plugin-decision.test.wire.asks-arbitrary */
const asksArbitrary = oneof(
  array(askArbitrary, { maxLength: MOST_ASKS, size: "max" }),
  array(shortAskArbitrary, { maxLength: MOST_ASKS, size: "max" }),
);

oracleProperty<Plan, readonly string[]>({
  id: "oxlint-plugin-decision.wire.requests",
  owns: ["src/providers/wire.ts#snippetWires", "src/providers/wire.ts#fileWires"],
  law: {
    statement:
      "Every question is sent once, next to the snippet and the context it asks about, and its answer is read back for that question. A request never repeats a snippet or a context. A request for one snippet carries no other snippet or context. A request holds at least one question and at most 64 and, unless it holds a single one, no more bytes than twice the tokens the model can read. A single question that is longer than that is marked as one that does not fit. No request is sent that these limits do not need.",
    authority: "libs/oxlint-plugin-decision/README.md",
    limits:
      "Up to 150 questions about sources of up to 270,000 bytes. The size of a request is checked to within 10,000 bytes.",
  },
  histories: {
    arbitrary: record({
      asks: asksArbitrary,
      perSnippet: boolean(),
    }),
    states: Rec.values(STATES),
    constructed: [
      {
        name: STATES.fullFile,
        enters: [STATES.fullFile],
        build: shortAsks(LIMITS.questions, false),
      },
      {
        name: STATES.overfullFile,
        enters: [STATES.overfullFile],
        build: shortAsks(LIMITS.questions + LONE_COUNT, false),
      },
      {
        name: STATES.fullSnippet,
        enters: [STATES.fullSnippet],
        build: shortAsks(LIMITS.questions, true),
      },
      {
        name: STATES.overfullSnippet,
        enters: [STATES.overfullSnippet],
        build: shortAsks(LIMITS.questions + LONE_COUNT, true),
      },
      {
        name: STATES.bytes,
        enters: [STATES.bytes],
        build: (): Plan => aboutFiles,
      },
      {
        name: STATES.alone,
        enters: [STATES.alone],
        build: ({ perSnippet }): Plan => ({ ...aboutLongFile, perSnippet }),
      },
      {
        name: STATES.nothing,
        enters: [STATES.nothing],
        build: ({ perSnippet }): Plan => ({ asks: [], perSnippet }),
      },
    ],
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  reached: statesIn,
  model: ({ asks }) => {
    const labels = pipe(
      asks,
      Arr.map((ask) => labelOf(askOf(ask))),
    );
    return Arr.sort(labels, Str.Order);
  },
  driver: ({ asks, perSnippet }, observe) => {
    const requests = pipe(wiresOf({ asks, perSnippet }), Arr.map(sentIn));
    const all = together(requests);
    observe("reads", Arr.sort(all.reads, Str.Order));
    observe("answers", Arr.sort(all.answers, Str.Order));
    observe("repeats", pipe(requests, Arr.some(repeatsText)));
    observe("empty", pipe(requests, Arr.some(isEmpty)));
    observe("overfull", pipe(requests, Arr.some(isOverfull)));
    observe("misjudged", pipe(requests, Arr.some(isMisjudged)));
    observe("mixed", perSnippet && pipe(requests, Arr.some(isMixed)));
    observe("needless", sendsNeedless(requests, perSnippet));
  },
  check: (_plan, observations, asked) =>
    differs("reads", "every question once", valueAt(observations, "reads"), asked) ??
    differs("answers", "every answer", valueAt(observations, "answers"), asked) ??
    differs("repeats", "each text once", valueAt(observations, "repeats"), false) ??
    differs("empty", "a question in each request", valueAt(observations, "empty"), false) ??
    differs("overfull", "a request within the limits", valueAt(observations, "overfull"), false) ??
    differs("misjudged", "what fits", valueAt(observations, "misjudged"), false) ??
    differs("mixed", "only its own snippet", valueAt(observations, "mixed"), false) ??
    differs("needless", "no needless request", valueAt(observations, "needless"), false) ??
    pass,
});
