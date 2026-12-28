import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, pipe } from "effect";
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

/** @hime5 oxlint-plugin-decision.test.late-rests.asked */
const ASKED = "asked";

/** @hime5 oxlint-plugin-decision.test.late-rests.file */
interface File {
  readonly endpoint: string;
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

const restsFor = (
  asked: readonly TimedFile[],
  { endpoint, now }: TimedFile,
): Option.Option<string> => {
  const latest = pipe(
    asked,
    Arr.filter((earlier) => earlier.endpoint === endpoint),
    Arr.takeRight(LATE_IN_A_ROW),
  );
  const everyLate = pipe(
    latest,
    Arr.every(({ late }) => late),
  );
  if (latest.length < LATE_IN_A_ROW || !everyLate) {
    return Option.none();
  }
  return Arr.last(latest).pipe(
    Option.filter((last) => now < last.now + REST_MS),
    Option.map(({ reason }) => reason),
  );
};

const expectedFor = (files: readonly File[]): readonly string[] =>
  Arr.reduce(timed(files), { asked: [], outcomes: [] }, ({ asked, outcomes }: Seen, file): Seen =>
    Option.match(restsFor(asked, file), {
      onNone: () => ({ asked: [...asked, file], outcomes: [...outcomes, ASKED] }),
      onSome: (reason) => ({ asked, outcomes: [...outcomes, reason] }),
    }),
  ).outcomes;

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
  afterMs: oneof(nat({ max: LONGEST_GAP_MS }), constant(REST_MS)),
  late: boolean(),
});

oracleProperty<readonly File[], readonly string[]>({
  id: "oxlint-plugin-decision.late-rests.asked-again",
  owns: ["src/settle-asks/late-rests.ts#makeLateRests"],
  law: {
    statement:
      "A provider that left two files in a row without an answer in time is asked nothing for ten minutes, and what would have been asked meanwhile fails for the reason of the last file. After that it is asked again, and one more late file stops it again. A file answered in time starts the count anew.",
    authority: "libs/oxlint-plugin-decision/skills/tune-decision-rules/SKILL.md",
    limits: "Up to sixteen files that ask two providers.",
  },
  histories: {
    arbitrary: array(fileArbitrary, { maxLength: MOST_FILES, size: "max" }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: expectedFor,
  driver: (files, observe) => {
    const rests = makeLateRests();
    const seen = pipe(
      timed(files),
      Arr.map(({ endpoint, now, late, reason }) => {
        const resting = rests.at(endpoint, now);
        if (Option.isNone(resting)) {
          rests.finish({ endpoint, now, timeliness: timelinessOf(late, reason) });
        }
        return pipe(
          resting,
          Option.map((cause) => noAnswerReason({ kind: "resting", cause })),
          Option.getOrElse(() => ASKED),
        );
      }),
    );
    observe("seen", seen);
  },
  check: (_files, observations, expected) =>
    differs("seen", "files that ask the provider", valueAt(observations, "seen"), expected) ?? pass,
});
