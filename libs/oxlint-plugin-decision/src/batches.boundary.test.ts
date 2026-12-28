import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { placesIn } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, inTurn, yes } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, Latch, Order, String as Str, pipe } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.batches.small */
const SMALL = {
  calls: 1,
  callChars: 10,
  rules: 1,
  questionChars: 10,
  context: { scope: "node" },
} as const;

/** @hime5 oxlint-plugin-decision.test.batches.jev */
const JEV = { ...SMALL, model: "typesafe/jev-latest" };

/** @hime5 oxlint-plugin-decision.test.batches.clef */
const CLEF = { ...SMALL, model: "cloudflare/@cf/cloudflare/clef-flash" };

/** @hime5 oxlint-plugin-decision.test.batches.cases */
const CASES = [
  { ...JEV, name: "64 questions of a file", calls: 64, sent: "64" },
  { ...JEV, name: "65 questions of a file", calls: 65, sent: "64 1" },
  { ...JEV, name: "80,000 characters of code", calls: 2, callChars: 40_000, sent: "2" },
  { ...JEV, name: "80,002 characters of code", calls: 2, callChars: 40_001, sent: "1 1" },
  {
    ...JEV,
    name: "80,000 characters of code and of the source around it",
    calls: 2,
    callChars: 30_000,
    context: { scope: "lines", before: 0, after: 0 },
    sent: "1 1",
  },
  { ...JEV, name: "one call of 80,001 characters", callChars: 80_001, sent: "1" },
  {
    ...JEV,
    name: "a little less than 160,000 characters of code and questions",
    callChars: 38_000,
    rules: 2,
    questionChars: 60_000,
    sent: "2",
  },
  {
    ...JEV,
    name: "a little more than 160,000 characters of code and questions",
    callChars: 41_000,
    rules: 2,
    questionChars: 60_000,
    sent: "1 1",
  },
  { ...CLEF, name: "64 questions about one call", rules: 64, sent: "64" },
  { ...CLEF, name: "65 questions about one call", rules: 65, sent: "64 1" },
] as const;

const callOf = (index: number, chars: number): string => {
  const { length } = "log()";
  return `log(${Str.padStart(chars - length, "_")(String(index))})`;
};

const inBatches = Effect.fn(function* test(one: (typeof CASES)[number]) {
  const { env, requests } = yield* fakeProvider(answering(yes));
  const source = pipe(
    Arr.makeBy(one.calls, (index) => `${callOf(index, one.callChars)};\n`),
    Arr.join(""),
  );
  const rules = Arr.makeBy(one.rules, (index) => ({
    ...LOG_RULE,
    id: `rule-${String(index)}`,
    context: one.context,
    question: Str.padEnd(one.questionChars, "?")(`Rule ${String(index)}`),
  }));
  const setup = { model: one.model, maxSnippetChars: 100_000, timeoutMs: 60_000, rules };
  const run = yield* lintOnce({ files: { "a.js": source }, setup, env });
  const received = yield* requests;
  const sizes = pipe(
    received,
    Arr.map(({ asked }) => asked.length),
    (all) => Arr.sort(all, Order.flip(Order.Number)),
    Arr.map(String),
    Arr.join(" "),
  );
  deepStrictEqual(
    { sent: sizes, findings: placesIn(run).length, stderr: run.stderr },
    { sent: one.sent, findings: one.calls * one.rules, stderr: "" },
  );
});

/** @hime5 oxlint-plugin-decision.test.batches.first-waits */
const firstWaits = Effect.gen(function* firstWaits() {
  const secondCame = yield* Latch.make();
  const saysYes = answering(yes);
  return yield* inTurn(
    [(received): ReturnType<typeof saysYes> => Effect.andThen(secondCame.await, saysYes(received))],
    (received) => Effect.andThen(secondCame.open, saysYes(received)),
  );
});

const atTheSameTime = Effect.fn(function* test() {
  const reply = yield* firstWaits;
  const { env } = yield* fakeProvider(reply);
  const setup = { model: CLEF.model, timeoutMs: 5000, rules: [LOG_RULE] };
  const run = yield* lintOnce({ files: { "a.js": "log(1);\nlog(2);\n" }, setup, env });
  deepStrictEqual(
    { findings: placesIn(run), stderr: run.stderr },
    { findings: ["a.js:1:1", "a.js:2:1"], stderr: "" },
  );
});

layer(nodeServices, { excludeTestServices: true })("the requests about one file", (it) => {
  it.effect("are sent at the same time", atTheSameTime);
});

layer(nodeServices, { excludeTestServices: true })("one request holds", (it) => {
  it.effect.each(CASES)("$name or leaves the rest to the next one", inBatches);
});
