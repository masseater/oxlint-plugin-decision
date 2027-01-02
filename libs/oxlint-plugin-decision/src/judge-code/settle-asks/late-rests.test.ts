import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, Predicate, Record as Rec, pipe } from "effect";
import { array, boolean, constant, constantFrom, nat, oneof, record } from "fast-check";

import { noAnswerReason } from "#/ask/index.ts";

import { makeLateRests } from "./late-rests.ts";
import type { Timeliness } from "./late-rests.ts";

/** @hime5 oxlint-plugin-decision.test.late-rests.runs */
const RUNS = 400;

/** @hime5 oxlint-plugin-decision.test.late-rests.first-seed */
const FIRST_SEED = 1;

/** @hime5 oxlint-plugin-decision.test.late-rests.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [FIRST_SEED];

/** @hime5 oxlint-plugin-decision.test.late-rests.start */
const START = 0;

/** @hime5 oxlint-plugin-decision.test.late-rests.rest-ms */
const REST_MS = 600_000;

/** @hime5 oxlint-plugin-decision.test.late-rests.longest-gap-ms */
const LONGEST_GAP_MS = 400_000;

/** @hime5 oxlint-plugin-decision.test.late-rests.most-files */
const MOST_FILES = 16;

/** @hime5 oxlint-plugin-decision.test.late-rests.late-in-a-row */
const LATE_IN_A_ROW = 2;

/** @hime5 oxlint-plugin-decision.test.late-rests.endpoints */
const ENDPOINTS: readonly string[] = ["one", "other"];

/** @hime5 oxlint-plugin-decision.test.late-rests.texts */
const TEXTS: readonly string[] = ["first", "second"];

/** @hime5 oxlint-plugin-decision.test.late-rests.asked */
const ASKED = "asked";

/** @hime5 oxlint-plugin-decision.test.late-rests.file */
interface File {
  readonly endpoint: string;
  readonly text: string;
  readonly afterMs: number;
  readonly late: boolean;
}

/** @hime5 oxlint-plugin-decision.test.late-rests.timed-file */
interface TimedFile extends File {
  readonly now: number;
  readonly reason: string;
}

/** @hime5 oxlint-plugin-decision.test.late-rests.seen */
interface Seen {
  readonly asked: readonly TimedFile[];
  readonly outcomes: readonly string[];
}

const timelinessOf = (late: boolean, message: string): Timeliness => {
  if (late) {
    return { kind: "late", cause: { kind: "crash", message } };
  }
  return { kind: "in-time" };
};

const timed = (files: readonly File[]): readonly TimedFile[] => {
  let now = START;
  return pipe(
    files,
    Arr.map((file, index) => {
      now += file.afterMs;
      return { ...file, now, reason: `late ${String(index)}` };
    }),
  );
};

const lateInARow = (asked: readonly TimedFile[], endpoint: string): readonly TimedFile[] =>
  pipe(
    asked,
    Arr.filter((earlier) => earlier.endpoint === endpoint),
    Arr.reverse,
    Arr.takeWhile(({ late }) => late),
  );

const textsOf = (files: readonly TimedFile[]): ReadonlySet<string> =>
  new Set(
    pipe(
      files,
      Arr.map(({ text }) => text),
    ),
  );

const restsFor = (
  asked: readonly TimedFile[],
  { endpoint, now }: TimedFile,
): Option.Option<string> => {
  const late = lateInARow(asked, endpoint);
  return Arr.head(late).pipe(
    Option.filter((last) => textsOf(late).size >= LATE_IN_A_ROW && now < last.now + REST_MS),
    Option.map(({ reason }) => reason),
  );
};

const seenIn = (files: readonly TimedFile[]): Seen =>
  Arr.reduce(files, { asked: [], outcomes: [] }, ({ asked, outcomes }: Seen, file): Seen =>
    Option.match(restsFor(asked, file), {
      onNone: () => ({ asked: [...asked, file], outcomes: [...outcomes, ASKED] }),
      onSome: (reason) => ({ asked, outcomes: [...outcomes, reason] }),
    }),
  );

const expectedFor = (files: readonly File[]): readonly string[] => seenIn(timed(files)).outcomes;

/** @hime5 oxlint-plugin-decision.test.late-rests.states */
const STATES = {
  resting: "asked nothing after two late files",
  over: "asked at the moment a rest ends",
  again: "asked nothing after one more late file",
  same: "asked after one file was late twice",
} as const;

/** @hime5 oxlint-plugin-decision.test.late-rests.one-ms */
const ONE_MS = 1;

const stateOf = (
  files: readonly TimedFile[],
  file: TimedFile,
  index: number,
): readonly string[] => {
  const { asked } = seenIn(Arr.take(files, index));
  const isResting = (now: number): boolean => Option.isSome(restsFor(asked, { ...file, now }));
  if (!isResting(file.now)) {
    const late = lateInARow(asked, file.endpoint);
    const isLateTwice = late.length >= LATE_IN_A_ROW && textsOf(late).size < LATE_IN_A_ROW;
    return [
      ...Option.toArray(Option.liftPredicate(STATES.over, () => isResting(file.now - ONE_MS))),
      ...Option.toArray(Option.liftPredicate(STATES.same, () => isLateTwice)),
    ];
  }
  const [last, ...earlier] = pipe(
    asked,
    Arr.filter(({ endpoint }) => endpoint === file.endpoint),
    Arr.reverse,
  );
  const restedBefore =
    Predicate.isNotUndefined(last) &&
    Option.isSome(restsFor(Arr.reverse(earlier), { ...last, now: last.now - REST_MS }));
  return [
    STATES.resting,
    ...Option.toArray(Option.liftPredicate(STATES.again, () => restedBefore)),
  ];
};

const statesIn = (files: readonly File[]): readonly string[] => {
  const all = timed(files);
  return pipe(
    all,
    Arr.flatMap((file, index) => stateOf(all, file, index)),
  );
};

/** @hime5 oxlint-plugin-decision.test.late-rests.two-late */
const TWO_LATE: readonly File[] = [
  { endpoint: "one", text: "first", afterMs: START, late: true },
  { endpoint: "one", text: "second", afterMs: START, late: true },
];

/** @hime5 oxlint-plugin-decision.test.late-rests.at-once */
const AT_ONCE: File = { endpoint: "one", text: "first", afterMs: START, late: false };

/** @hime5 oxlint-plugin-decision.test.late-rests.one-late */
const ONE_LATE: File = { ...AT_ONCE, late: true };

/** @hime5 oxlint-plugin-decision.test.late-rests.after-the-rest */
const AFTER_THE_REST: File = { ...AT_ONCE, afterMs: REST_MS };

const thenFiles =
  (last: readonly File[]) =>
  (files: readonly File[]): readonly File[] => [
    ...Arr.take(files, MOST_FILES - last.length),
    ...last,
  ];

const valueAt = (observations: readonly Observation[], checkpoint: string): unknown =>
  pipe(
    observations,
    Arr.findFirst((observation) => observation.checkpoint === checkpoint),
    Option.map(({ value }) => value),
    Option.getOrUndefined,
  );

/** @hime5 oxlint-plugin-decision.test.late-rests.file-arbitrary */
const fileArbitrary = record({
  endpoint: constantFrom(...ENDPOINTS),
  text: constantFrom(...TEXTS),
  afterMs: oneof(nat({ max: LONGEST_GAP_MS }), constant(REST_MS)),
  late: boolean(),
});

oracleProperty<readonly File[], readonly string[]>({
  id: "oxlint-plugin-decision.late-rests.asked-again",
  owns: ["src/judge-code/settle-asks/late-rests.ts#makeLateRests"],
  law: {
    statement:
      "A model that left two files in a row without an answer in time, and a provider that two files in a row could not reach, is asked nothing for the length of its rest, and what would have been asked meanwhile fails for the reason of the last file. After that it is asked again, and one more late file stops it again. A file answered in time starts the count anew, and a file that is linted again with the same text does not count twice.",
    authority: "libs/oxlint-plugin-decision/skills/tune-decision-rules/SKILL.md",
    limits: "Up to sixteen files that ask two providers.",
  },
  histories: {
    arbitrary: array(fileArbitrary, { maxLength: MOST_FILES, size: "max" }),
    states: Rec.values(STATES),
    constructed: [
      {
        name: STATES.resting,
        enters: [STATES.resting],
        build: thenFiles([AFTER_THE_REST, ...TWO_LATE, AT_ONCE]),
      },
      {
        name: STATES.over,
        enters: [STATES.over],
        build: thenFiles([AFTER_THE_REST, ...TWO_LATE, AFTER_THE_REST]),
      },
      {
        name: STATES.again,
        enters: [STATES.again],
        build: thenFiles([AFTER_THE_REST, ...TWO_LATE, { ...AFTER_THE_REST, late: true }, AT_ONCE]),
      },
      {
        name: STATES.same,
        enters: [STATES.same],
        build: thenFiles([AFTER_THE_REST, ONE_LATE, ONE_LATE, AT_ONCE]),
      },
    ],
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  reached: statesIn,
  model: expectedFor,
  driver: (files, observe) => {
    const rests = makeLateRests(REST_MS);
    const seen = pipe(
      timed(files),
      Arr.map(({ endpoint, text, now, late, reason }) => {
        const resting = rests.at(endpoint, now);
        if (Option.isNone(resting)) {
          rests.finish({
            source: endpoint,
            linted: text,
            now,
            timeliness: timelinessOf(late, reason),
          });
        }
        return pipe(
          resting,
          Option.map((cause) => noAnswerReason({ kind: "failed", cause })),
          Option.getOrElse(() => ASKED),
        );
      }),
    );
    observe("seen", seen);
  },
  check: (_files, observations, expected) =>
    differs("seen", "files that ask the provider", valueAt(observations, "seen"), expected) ?? pass,
});
