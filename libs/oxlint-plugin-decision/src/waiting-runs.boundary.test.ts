import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual } from "@effect/vitest/utils";
import { explanationsIn } from "@r_masseater/oxlint-trial/explanations";
import { placesIn } from "@r_masseater/oxlint-trial/findings";
import {
  lint,
  makeProject,
  pluginFiles,
  startLint,
  writeFiles,
} from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, inTurn, replying, yes } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, Fiber, Latch, pipe } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

type Replier = ReturnType<typeof answering>;

/** @hime5 oxlint-plugin-decision.test.waiting-runs.setup */
const SETUP = { timeoutMs: 60_000, rules: [LOG_RULE] };

/** @hime5 oxlint-plugin-decision.test.waiting-runs.twice */
const TWICE = 2;

const saysYes = answering(yes);

const oneCall = Effect.fn(function* oneCall(reply: Replier, setup: object = SETUP) {
  const { env, asked, requests } = yield* fakeProvider(reply);
  const cwd = yield* makeProject({ files: { "a.js": "log(1);\n" }, setup });
  const lintProject = Effect.gen(function* lintProject() {
    const run = yield* lint(cwd, { env });
    const { length } = yield* asked;
    return { run, seen: { findings: placesIn(run).length, asked: length } };
  });
  return { cwd, env, asked, requests, lintProject };
});

const silentOnce = Effect.fn(function* silentOnce(next: Replier) {
  const wasAsked = yield* Latch.make();
  const silent: Replier = () => Effect.andThen(wasAsked.open, Effect.never);
  const reply = yield* inTurn([silent], next);
  return { reply, wasAsked };
});

const waitingRun = Effect.fn(function* test() {
  const { reply, wasAsked } = yield* silentOnce((received) =>
    Effect.delay(saysYes(received), "2 seconds"),
  );
  const { cwd, env, lintProject } = yield* oneCall(reply, {
    ...SETUP,
    timeoutMs: 12_000,
  });
  const waiting = yield* Effect.tap(startLint(cwd, { env }), () => wasAsked.await);
  const { run, seen } = yield* lintProject;
  const first = yield* waiting.ended;
  deepStrictEqual(
    { ...seen, stderr: run.stderr, first: placesIn(first) },
    { findings: 1, asked: 2, stderr: "", first: ["a.js:1:1"] },
  );
});

const overtakenRun = Effect.fn(function* test() {
  const wasAsked = yield* Latch.make();
  const slow: Replier = (received) =>
    Effect.andThen(wasAsked.open, Effect.delay(saysYes(received), "8 seconds"));
  const reply = yield* inTurn([slow], () => Effect.never);
  const { cwd, env, lintProject } = yield* oneCall(reply, { ...SETUP, timeoutMs: 11_000 });
  const slowRun = yield* Effect.tap(startLint(cwd, { env }), () => wasAsked.await);
  yield* writeFiles(cwd, pluginFiles({ setup: SETUP }));
  const { run, seen } = yield* lintProject.pipe(Effect.timeout("40 seconds"), Effect.orDie);
  const first = yield* slowRun.ended;
  deepStrictEqual(
    { ...seen, stderr: run.stderr, first: placesIn(first) },
    { findings: 1, asked: 2, stderr: "", first: ["a.js:1:1"] },
  );
});

const isAboutOne = ({ snippet }: { readonly snippet: string }): boolean => snippet === "log(1)";

/** @hime5 oxlint-plugin-decision.test.waiting-runs.refuses-one */
const refusesOne = Effect.gen(function* refusesOne() {
  const otherAsked = yield* Latch.make();
  const refuses = replying({ status: 400, json: { errors: [{ message: "odd" }] } });
  const reply: Replier = (received) => {
    if (pipe(received.asked, Arr.some(isAboutOne))) {
      return refuses(received);
    }
    return Effect.andThen(otherAsked.open, Effect.never);
  };
  return { reply, otherAsked };
});

const refusedQuestion = Effect.fn(function* test() {
  const { reply, otherAsked } = yield* refusesOne;
  const { cwd, env, asked, lintProject } = yield* oneCall(reply, {
    ...SETUP,
    model: "cloudflare/@cf/cloudflare/clef-flash",
  });
  yield* writeFiles(cwd, { "a.js": "log(1);\nlog(2);\n" });
  const waiting = yield* Effect.tap(startLint(cwd, { env }), () => otherAsked.await);
  yield* writeFiles(cwd, { "a.js": "log(1);\n" });
  const { run } = yield* lintProject.pipe(Effect.timeout("10 seconds"), Effect.orDie);
  yield* waiting.kill;
  const again = yield* asked.pipe(Effect.map(Arr.filter(isAboutOne)));
  deepStrictEqual(again.length, TWICE, run.stderr);
  assertInclude(run.stderr, "http 400: odd");
});

const hurriedRun = Effect.fn(function* test() {
  const { reply, wasAsked } = yield* silentOnce(saysYes);
  const { cwd, env, lintProject } = yield* oneCall(reply);
  const waiting = yield* Effect.tap(startLint(cwd, { env }), () => wasAsked.await);
  yield* writeFiles(cwd, {
    ...pluginFiles({ setup: { ...SETUP, timeoutMs: 5000 } }),
    "a.js": "log(1);\nlog(2);\n",
    "b.js": "log(1);\nlog(3);\n",
    "c.js": "log(1);\nlog(4);\n",
  });
  const { run, seen } = yield* lintProject;
  yield* waiting.kill;
  deepStrictEqual(seen, { findings: 3, asked: 4 });
  assertInclude(
    run.stderr,
    "did not answer about some code, so it passes: typesafe/jev-latest: timeout",
  );
});

const sharedAnswer = Effect.fn(function* test() {
  const wasAsked = yield* Latch.make();
  const { cwd, env, requests } = yield* oneCall((received) =>
    Effect.andThen(wasAsked.open, Effect.delay(saysYes(received), "2 seconds")),
  );
  const first = yield* Effect.tap(startLint(cwd, { env }), () => wasAsked.await);
  const run = yield* lint(cwd, { env: { ...env, OXLINT_DECISION_EXPLAIN: "json" } });
  yield* first.ended;
  const { length } = yield* requests;
  const cached = pipe(
    explanationsIn(run),
    Arr.map((one) => one.cached),
  );
  deepStrictEqual({ requests: length, cached }, { requests: 1, cached: [true] });
});

const killedRun = Effect.fn(function* test() {
  const { reply, wasAsked } = yield* silentOnce(saysYes);
  const { cwd, env, asked, lintProject } = yield* oneCall(reply);
  const killed = yield* Effect.tap(startLint(cwd, { env }), () => wasAsked.await);
  const other = yield* Effect.forkScoped(lintProject);
  yield* Effect.sleep("3 seconds");
  const whileHeld = yield* asked;
  yield* killed.kill;
  const { run, seen } = yield* Fiber.join(other).pipe(Effect.timeout("10 seconds"), Effect.orDie);
  deepStrictEqual(
    { whileHeld: whileHeld.length, stderr: run.stderr, ...seen },
    { whileHeld: 1, stderr: "", findings: 1, asked: 2 },
  );
});

layer(nodeServices, { excludeTestServices: true })("a saved answer", (it) => {
  it.effect("is asked for by the next run when a run is killed", killedRun);
});

layer(nodeServices, { excludeTestServices: true })("an answer another run waits for", (it) => {
  it.effect("is used as a saved one when it comes", sharedAnswer);

  it.effect("is asked for again when it takes too long", waitingRun);

  it.effect("is used when it comes before the answer to this run", overtakenRun);

  it.effect("is asked for at once when the other run got none", refusedQuestion);

  it.effect(
    "is missing when the time of this run ends first, and the other questions are asked",
    hurriedRun,
  );
});
