import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { outputOf, placesIn } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import {
  answering,
  droppingConnection,
  inTurn,
  replying,
  yes,
} from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Clock, Effect, Number as Num, Ref, pipe } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

type Replier = ReturnType<typeof answering>;

/** @hime5 oxlint-plugin-decision.test.asking-again.overloaded */
const OVERLOADED = { status: 503, json: { errors: [{ message: "overloaded" }] } };

const overloaded = replying(OVERLOADED);

/** @hime5 oxlint-plugin-decision.test.asking-again.one-call */
interface OneCall {
  readonly reply: Replier;
  readonly timeoutMs: number;
}

const lintOneCall = Effect.fn(function* lintOneCall({ reply, timeoutMs }: OneCall) {
  const askedAt = yield* Ref.make<readonly number[]>([]);
  const { env } = yield* fakeProvider((received) =>
    Clock.currentTimeMillis.pipe(
      Effect.flatMap((now) => Ref.update(askedAt, (before) => Arr.append(before, now))),
      Effect.andThen(reply(received)),
    ),
  );
  const run = yield* lintOnce({
    files: { "a.js": "log(1);\n" },
    setup: { timeoutMs, rules: [LOG_RULE] },
    env,
  });
  const times = yield* Ref.get(askedAt);
  return { run, times, seen: { findings: placesIn(run).length, requests: times.length } };
});

const afterADrop = Effect.fn(function* test() {
  const reply = yield* inTurn([droppingConnection], answering(yes));
  const { run, seen } = yield* lintOneCall({ reply, timeoutMs: 20_000 });
  deepStrictEqual({ ...seen, stderr: run.stderr }, { findings: 1, requests: 2, stderr: "" });
});

const afterEveryDrop = Effect.fn(function* test() {
  const { run, seen } = yield* lintOneCall({ reply: droppingConnection, timeoutMs: 20_000 });
  deepStrictEqual(seen, { findings: 0, requests: 2 });
  assertInclude(run.stderr, "network: ");
});

const lessOften = Effect.fn(function* test() {
  const { run, seen } = yield* lintOneCall({ reply: overloaded, timeoutMs: 2500 });
  deepStrictEqual(seen, { findings: 0, requests: 3 }, run.stderr);
  assertInclude(run.stderr, "http 503: overloaded");
});

const withoutAnAnswer = Effect.fn(function* test() {
  const reply = yield* inTurn([overloaded], () => Effect.never);
  const { run, seen } = yield* lintOneCall({ reply, timeoutMs: 2000 });
  deepStrictEqual(seen, { findings: 0, requests: 2 });
  assertInclude(run.stderr, "did not answer about some code, so it passes: http 503: overloaded");
});

/** @hime5 oxlint-plugin-decision.test.asking-again.one-second */
const ONE_SECOND = 1000;

/** @hime5 oxlint-plugin-decision.test.asking-again.one */
const ONE = 1;

const afterTheWait = Effect.fn(function* test() {
  const busy = replying({ ...OVERLOADED, headers: { "retry-after": "1" } });
  const reply = yield* inTurn([busy], answering(yes));
  const { times, seen } = yield* lintOneCall({ reply, timeoutMs: 20_000 });
  deepStrictEqual(seen, { findings: 1, requests: 2 });
  const waited = pipe(
    Arr.zipWith(times, Arr.drop(times, ONE), (before, after) => after - before),
    Num.sumAll,
  );
  assertTrue(waited >= ONE_SECOND, `${String(waited)} ms`);
});

/** @hime5 oxlint-plugin-decision.test.asking-again.no-wait */
const NO_WAIT = { "retry-after": "0" };

const notAtOnce = Effect.fn(function* test() {
  const reply = replying({ ...OVERLOADED, headers: NO_WAIT });
  const { run, seen } = yield* lintOneCall({ reply, timeoutMs: 2500 });
  deepStrictEqual(seen, { findings: 0, requests: 3 }, run.stderr);
});

/** @hime5 oxlint-plugin-decision.test.asking-again.final */
const FINAL = [
  { name: "refuses the key", status: 401, message: "bad key", findings: 0 },
  { name: "says the credit is spent", status: 402, message: "no credit left", findings: 0 },
  { name: "refuses the request", status: 400, message: "bad request", findings: 0 },
  { name: "finds the request too long", status: 413, message: "large", findings: 1 },
] as const;

const givesUp = Effect.fn(function* test({ status, message, findings }: (typeof FINAL)[number]) {
  const reply = replying({ status, json: { errors: [{ message }] }, headers: NO_WAIT });
  const { run, seen } = yield* lintOneCall({ reply, timeoutMs: 2500 });
  deepStrictEqual(seen, { findings, requests: 1 });
  assertInclude(outputOf(run), `http ${String(status)}: ${message}`);
});

layer(nodeServices, { excludeTestServices: true })("a provider", (it) => {
  it.effect("that drops a connection is asked again", afterADrop);

  it.effect("that drops the connection again is given up", afterEveryDrop);

  it.effect("that stays overloaded is asked less and less often", lessOften);

  it.effect("that fails and then says nothing is quoted with the failure", withoutAnAnswer);

  it.effect("that names a wait is asked again only after it", afterTheWait);

  it.effect(
    "that stays overloaded and names a wait of zero is asked less and less often",
    notAtOnce,
  );

  it.effect.each(FINAL)("that $name is not asked again, even when it names a wait", givesUp);
});
