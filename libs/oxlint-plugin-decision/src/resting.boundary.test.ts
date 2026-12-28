import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { placesIn } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, choose, inTurn, no, replying, yes } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.resting.files */
const FILES = {
  "a.js": "log(1);\n",
  "b.js": "log(2);\n",
  "c.js": "log(3);\n",
  "d.js": "log(4);\n",
};

const saysYes = answering(yes);

const silent: typeof saysYes = () => Effect.never;

const lateInBetween = Effect.fn(function* test() {
  const reply = yield* inTurn([silent, saysYes, silent], saysYes);
  const { env, asked } = yield* fakeProvider(reply);
  const setup = { timeoutMs: 1500, rules: [LOG_RULE] };
  const run = yield* lintOnce({ files: FILES, setup, env });
  const { length } = yield* asked;
  deepStrictEqual({ findings: placesIn(run).length, asked: length }, { findings: 2, asked: 4 });
});

/** @hime5 oxlint-plugin-decision.test.resting.prompt-failures */
const PROMPT_FAILURES = [
  { name: "refuses to answer", reply: answering(() => ({ type: "refusal" })) },
  { name: "gives no valid answer", reply: answering(() => ({ type: "essay" })) },
  {
    name: "answers another question",
    reply: answering(() => choose({ choice: "L1", probability: 1 })),
  },
  { name: "refuses each request", reply: replying({ status: 400, json: {} }) },
] as const;

const failsInTime = Effect.fn(function* test({ reply }: (typeof PROMPT_FAILURES)[number]) {
  const { env, asked } = yield* fakeProvider(reply);
  yield* lintOnce({ files: FILES, setup: { rules: [LOG_RULE] }, env });
  const { length } = yield* asked;
  deepStrictEqual({ asked: length }, { asked: 4 });
});

const afterTheWait = Effect.fn(function* test() {
  const busy = replying({ status: 429, json: {}, headers: { "retry-after": "2" } });
  const clef = yield* inTurn([busy], saysYes);
  const { env, requests } = yield* fakeProvider((received) => {
    if (Str.includes("clef")(received.path)) {
      return clef(received);
    }
    return Effect.delay(answering(no)(received), "1250 millis");
  });
  const model = ["cloudflare/@cf/cloudflare/clef-flash", "typesafe/jev-latest"];
  const setup = { model, timeoutMs: 1900, rules: [LOG_RULE] };
  const run = yield* lintOnce({ files: FILES, setup, env });
  const received = yield* requests;
  const toClef = pipe(
    received,
    Arr.filter(({ path }) => Str.includes("clef")(path)),
  );
  deepStrictEqual(
    { findings: placesIn(run).length, toClef: toClef.length },
    { findings: 2, toClef: 3 },
    run.stderr,
  );
});

layer(nodeServices, { excludeTestServices: true })("a provider", (it) => {
  it.effect("that answers between two late files keeps being asked", lateInBetween);

  it.effect.each(PROMPT_FAILURES)("that $name in time is asked about every file", failsInTime);

  it.effect("that names a long wait is asked again when it is over", afterTheWait);
});
