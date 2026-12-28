import { Array as Arr, Schema, String as Str, Struct, pipe } from "effect";

/** @hime5 oxlint-trial.explanations.no-time */
const NO_TIME = 0;

/** @hime5 oxlint-trial.explanations.question */
const Question = Schema.Struct({
  id: Schema.String,
  question: Schema.String,
  probabilities: Schema.Record(Schema.String, Schema.Finite),
});

/** @hime5 oxlint-trial.explanations.explanation */
const Explanation = Schema.Struct({
  file: Schema.String,
  line: Schema.Finite,
  column: Schema.Finite,
  rule: Schema.String,
  model: Schema.String,
  served: Schema.optionalKey(Schema.String),
  cutoff: Schema.Finite,
  cached: Schema.optionalKey(Schema.Boolean),
  durationMs: Schema.Int.check(Schema.isGreaterThanOrEqualTo(NO_TIME)),
  state: Schema.Struct({ chars: Schema.Finite, head: Schema.String }),
  questions: Schema.Array(Question),
  yes: Schema.optionalKey(Schema.Finite),
  error: Schema.optionalKey(Schema.String),
  reported: Schema.Boolean,
});

const decodeLine = Schema.decodeUnknownOption(Schema.fromJsonString(Explanation));

/** @hime5 oxlint-trial.explanations.printed */
interface Printed {
  readonly stderr: string;
}

const recordsIn = ({ stderr }: Printed): readonly (typeof Explanation.Type)[] =>
  pipe(
    Str.split(stderr, "\n"),
    Arr.map((line) => decodeLine(line)),
    Arr.getSomes,
  );

export const explanationsIn = (
  printed: Printed,
): readonly Omit<typeof Explanation.Type, "durationMs">[] =>
  pipe(recordsIn(printed), Arr.map(Struct.omit(["durationMs"])));

export const durationsIn = (printed: Printed): readonly number[] =>
  pipe(
    recordsIn(printed),
    Arr.map(({ durationMs }) => durationMs),
  );
