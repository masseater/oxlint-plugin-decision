import { Array as Arr, Console, Effect, Option, Schema } from "effect";

import { judgeText } from "./judge-text.ts";

/** Encodes the judgment as JSON for the parent test to read from standard output. */
const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/**
 * Text to judge, taken from the last command-line argument.
 * @hime5 oxlint-plugin-decision.test.judge-text-run.text
 */
const text = Option.getOrElse(Arr.last(process.argv), () => "");

/**
 * Judges the text against a sample rule in a child process and prints the result.
 * @hime5 oxlint-plugin-decision.test.judge-text-run.program
 */
const program = Effect.gen(function* run() {
  const judged = judgeText({
    rule: {
      id: "log-note",
      question: "Does this note record finished work instead of standing rules?",
      cutoff: 0.8,
    },
    text,
    model: "cloudflare/@cf/cloudflare/clef-flash",
    timeoutMs: 60_000,
  });
  const encoded = yield* encodeJson(judged);
  yield* Console.log(encoded);
});

Effect.runFork(program);
