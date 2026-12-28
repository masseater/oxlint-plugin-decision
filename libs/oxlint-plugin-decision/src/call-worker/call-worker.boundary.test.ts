import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, FileSystem, Record as Rec, String as Str, pipe } from "effect";

import { noAnswerReason } from "#/ask/index.ts";

import { callWorker } from "./index.ts";

type KeyedAsk = Parameters<typeof callWorker>[0]["jobs"][number]["asks"][number];

type WorkerReply = ReturnType<typeof callWorker>;

/** @hime5 oxlint-plugin-decision.test.call-worker.timeout-ms */
const TIMEOUT_MS = 1000;

/** @hime5 oxlint-plugin-decision.test.call-worker.timeout */
const TIMEOUT = 120_000;

/** @hime5 oxlint-plugin-decision.test.call-worker.served */
const SERVED = "timeout";

/** @hime5 oxlint-plugin-decision.test.call-worker.no-time */
const NO_TIME = 0;

/** @hime5 oxlint-plugin-decision.test.call-worker.ask */
const ASK: KeyedAsk = {
  key: "one",
  snippet: "ok();",
  about: { kind: "verdict", question: "Is it bad?" },
};

/** @hime5 oxlint-plugin-decision.test.call-worker.uncloneable */
const UNCLONEABLE: KeyedAsk = { ...ASK, about: new Proxy(ASK.about, {}) };

const askWith =
  (cwd: string) =>
  (ask: KeyedAsk): WorkerReply =>
    callWorker({
      cwd,
      leftMs: NO_TIME,
      timeoutMs: TIMEOUT_MS,
      jobs: [{ provider: "typesafe", endpoint: "", model: "jev-latest", asks: [ask] }],
    });

const reasonsIn = ({ settled }: WorkerReply): readonly string[] =>
  pipe(
    Rec.values(settled),
    Arr.map((one) => {
      if (one.kind === "answered") {
        return "answered";
      }
      return pipe(Str.split(noAnswerReason(one), ": "), Arr.headNonEmpty);
    }),
  );

/** @hime5 oxlint-plugin-decision.test.call-worker.goes-on */
const goesOn = Effect.gen(function* test() {
  const fs = yield* FileSystem.FileSystem;
  const cwd = yield* fs.makeTempDirectoryScoped();
  const replies = pipe([ASK, UNCLONEABLE, ASK], Arr.map(askWith(cwd)));
  deepStrictEqual(pipe(replies, Arr.map(reasonsIn)), [[SERVED], ["the worker failed"], [SERVED]]);
});

layer(nodeServices, { excludeTestServices: true })("the worker", (it) => {
  it.effect("answers the next file after a call that could not reach it", () => goesOn, TIMEOUT);
});
