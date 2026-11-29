import { Array as Arr, Console, Effect, Option, Schema } from "effect";

import { judgeText } from "./judge-text.ts";

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const text = Option.getOrElse(Arr.last(process.argv), () => "");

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
    env: {},
  });
  const encoded = yield* encodeJson(judged);
  yield* Console.log(encoded);
});

Effect.runFork(program);
