import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, FileSystem, Record as Rec, String as Str, pipe } from "effect";

import { callWorker } from "./call-worker.ts";
import type { KeyedAsk, WorkerReply } from "./decision/index.ts";

/** @hime5 oxlint-plugin-decision.test.call-worker.timeout-ms */
const TIMEOUT_MS = 1000;

/** @hime5 oxlint-plugin-decision.test.call-worker.timeout */
const TIMEOUT = 120_000;

/** @hime5 oxlint-plugin-decision.test.call-worker.served */
const SERVED = "the worker knows no provider nowhere";

/** @hime5 oxlint-plugin-decision.test.call-worker.ask */
const ASK: KeyedAsk = {
  key: "one",
  snippet: "ok();",
  about: { kind: "verdict", question: "Is it bad?", answer: { kind: "boolean" } },
};

/** @hime5 oxlint-plugin-decision.test.call-worker.uncloneable */
const UNCLONEABLE: KeyedAsk = { ...ASK, about: new Proxy(ASK.about, {}) };

const askWith =
  (cwd: string) =>
  (ask: KeyedAsk): WorkerReply =>
    callWorker(
      {
        kind: "jobs",
        cwd,
        leftMs: TIMEOUT_MS,
        holdMs: TIMEOUT_MS,
        jobs: [{ provider: "nowhere", endpoint: "", model: "none", asks: [ask] }],
      },
      TIMEOUT_MS,
    );

const reasonsIn = ({ settled }: WorkerReply): readonly string[] =>
  pipe(
    Rec.values(settled),
    Arr.map((one) => {
      if (one.ok) {
        return "answered";
      }
      return pipe(Str.split(one.reason, ": "), Arr.headNonEmpty);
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
