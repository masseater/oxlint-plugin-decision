import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { outputOf, placesIn } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import {
  answering,
  breakingOff,
  droppingConnection,
  inTurn,
  replying,
  yes,
} from "@r_masseater/oxlint-trial/replies";
import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Clock, Effect, Number as Num, Record as Rec, Ref } from "effect";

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

/** @hime5 oxlint-plugin-decision.test.asking-again.drops */
const DROPS = [
  { name: "breaks off in the middle of its answer", drops: [breakingOff] },
  {
    name: "drops three connections",
    drops: [droppingConnection, droppingConnection, droppingConnection],
  },
] as const;

const afterADrop = Effect.fn(function* test({ drops }: (typeof DROPS)[number]) {
  const reply = yield* inTurn(drops, answering(yes));
  const { run, seen } = yield* lintOneCall({ reply, timeoutMs: 20_000 });
  deepStrictEqual(
    { ...seen, stderr: run.stderr },
    { findings: 1, requests: Num.increment(drops.length), stderr: "" },
  );
});

const afterAnOverloadAndADrop = Effect.fn(function* test() {
  const reply = yield* inTurn([overloaded, droppingConnection], answering(yes));
  const { run, seen } = yield* lintOneCall({ reply, timeoutMs: 20_000 });
  deepStrictEqual({ ...seen, stderr: run.stderr }, { findings: 1, requests: 3, stderr: "" });
});

const afterEveryDrop = Effect.fn(function* test() {
  const { run, seen } = yield* lintOneCall({ reply: droppingConnection, timeoutMs: 20_000 });
  deepStrictEqual(seen, { findings: 0, requests: 4 });
  assertInclude(run.stderr, "network: ");
});

/** @hime5 oxlint-plugin-decision.test.asking-again.one */
const ONE = 1;

const waitsBetween = (times: readonly number[]): readonly number[] =>
  Arr.zipWith(times, Arr.drop(times, ONE), (before, after) => after - before);

/** @hime5 oxlint-plugin-decision.test.asking-again.no-wait */
const NO_WAIT = { "retry-after": "0" };

/** @hime5 oxlint-plugin-decision.test.asking-again.shortest-waits */
const SHORTEST_WAITS = { first: 375, second: 750 };

/** @hime5 oxlint-plugin-decision.test.asking-again.overload */
interface Overload {
  readonly name: string;
  readonly headers: Readonly<Record<string, string>>;
}

/** @hime5 oxlint-plugin-decision.test.asking-again.overloads */
const OVERLOADS: readonly Overload[] = [
  { name: "stays overloaded", headers: {} },
  { name: "stays overloaded and names a wait of zero", headers: NO_WAIT },
];

const lessOften = Effect.fn(function* test({ headers }: Overload) {
  const reply = replying({ ...OVERLOADED, headers });
  const { run, times } = yield* lintOneCall({ reply, timeoutMs: 5000 });
  deepStrictEqual(placesIn(run), [], run.stderr);
  assertInclude(run.stderr, "http 503: overloaded");
  const waits = waitsBetween(times);
  const areLongEnough = Arr.zipWith(
    waits,
    Rec.values(SHORTEST_WAITS),
    (wait, shortest) => wait >= shortest,
  );
  deepStrictEqual(areLongEnough, [true, true], `the waits are ${toJson(waits)}`);
});

const withoutAnAnswer = Effect.fn(function* test() {
  const reply = yield* inTurn([overloaded], () => Effect.never);
  const { run, seen } = yield* lintOneCall({ reply, timeoutMs: 5000 });
  deepStrictEqual(seen, { findings: 0, requests: 2 });
  assertInclude(
    run.stderr,
    "about some code, so it passes: typesafe/jev-latest: http 503: overloaded",
  );
});

/** @hime5 oxlint-plugin-decision.test.asking-again.one-second */
const ONE_SECOND = 1000;

/** @hime5 oxlint-plugin-decision.test.asking-again.named-waits */
const NAMED_WAITS = [
  { header: "retry-after", valueAt: (): string => "1" },
  { header: "x-ratelimit-reset", valueAt: (now: number): string => String(now + ONE_SECOND) },
] as const;

const afterTheWait = Effect.fn(function* test({ header, valueAt }: (typeof NAMED_WAITS)[number]) {
  const busy: Replier = (received) =>
    Clock.currentTimeMillis.pipe(
      Effect.flatMap((now) =>
        replying({ ...OVERLOADED, headers: { [header]: valueAt(now) } })(received),
      ),
    );
  const reply = yield* inTurn([busy], answering(yes));
  const { times, seen } = yield* lintOneCall({ reply, timeoutMs: 20_000 });
  deepStrictEqual(seen, { findings: 1, requests: 2 });
  const waited = Num.sumAll(waitsBetween(times));
  assertTrue(waited >= ONE_SECOND, `${String(waited)} ms`);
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
  const { run, seen } = yield* lintOneCall({ reply, timeoutMs: 20_000 });
  deepStrictEqual(seen, { findings, requests: 1 });
  assertInclude(outputOf(run), `http ${String(status)}: ${message}`);
});

layer(nodeServices, { excludeTestServices: true })("a provider", (it) => {
  it.effect.each(DROPS)("that $name is asked again", afterADrop);

  it.effect(
    "that drops a connection after it was overloaded is asked again",
    afterAnOverloadAndADrop,
  );

  it.effect("that drops every connection is given up", afterEveryDrop);

  it.effect.each(OVERLOADS)("that $name is asked less and less often", lessOften);

  it.effect("that fails and then says nothing is quoted with the failure", withoutAnAnswer);

  it.effect.each(NAMED_WAITS)("that names a wait in $header is asked again after it", afterTheWait);

  it.effect.each(FINAL)("that $name is not asked again, even when it names a wait", givesUp);
});
