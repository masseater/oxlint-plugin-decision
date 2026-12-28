import { Array as Arr, Effect, Order, Schema, String as Str, pipe } from "effect";

/** @hime5 oxlint-trial.findings.printed */
interface Printed {
  readonly stdout: string;
  readonly stderr: string;
}

/** @hime5 oxlint-trial.findings.span */
const Span = Schema.Struct({
  offset: Schema.Finite,
  line: Schema.Finite,
  column: Schema.Finite,
  length: Schema.Finite,
});

/** @hime5 oxlint-trial.findings.label */
const Label = Schema.Struct({ span: Span });

/** @hime5 oxlint-trial.findings.diagnostic */
const Diagnostic = Schema.Struct({
  message: Schema.String,
  labels: Schema.NonEmptyArray(Label),
});

/** @hime5 oxlint-trial.findings.report */
const Report = Schema.Struct({ diagnostics: Schema.Array(Diagnostic) });

const decodeReport = Schema.decodeEffect(Schema.fromJsonString(Report));

/** @hime5 oxlint-trial.findings.finding */
interface Finding {
  readonly message: string;
  readonly span: typeof Span.Type;
}

export const outputOf = ({ stdout, stderr }: Printed): string => `${stdout}${stderr}`;

export const findingLines = ({ stdout }: Printed): readonly string[] =>
  pipe(
    Str.split(stdout, "\n"),
    Arr.filter((line) => /\[(?:Error|Warning)\/[^\]]+\]$/u.test(line)),
  );

export const placesIn = (run: Printed): readonly string[] =>
  pipe(
    findingLines(run),
    Arr.map((line) => pipe(Str.split(line, ": "), Arr.headNonEmpty)),
    (places) => Arr.sort(places, Order.String),
  );

export const diagnosticsIn = ({ stdout }: Printed): Effect.Effect<readonly Finding[]> =>
  decodeReport(stdout).pipe(
    Effect.map(({ diagnostics }) =>
      pipe(
        diagnostics,
        Arr.map(({ message, labels }) => ({ message, span: Arr.headNonEmpty(labels).span })),
      ),
    ),
    Effect.orDie,
  );
