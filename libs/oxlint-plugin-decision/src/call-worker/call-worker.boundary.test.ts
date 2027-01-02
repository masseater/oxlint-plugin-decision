import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, String as Str, pipe } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { noAnswerReason } from "#/ask/index.ts";
import type { KeyedAsk } from "#/ask/index.ts";

import { callWorker } from "./index.ts";
import type { WorkerReply } from "./index.ts";

/** @hime5 oxlint-plugin-decision.test.call-worker.timeout-ms */
const TIMEOUT_MS = 1000;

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
  (ask: KeyedAsk): Effect.Effect<WorkerReply> =>
    callWorker({
      cwd,
      leftMs: NO_TIME,
      timeoutMs: TIMEOUT_MS,
      jobs: [{ provider: "typesafe", endpoint: "", model: "jev-latest", asks: [ask] }],
    });

const kindIn = (reason: string): string => pipe(Str.split(reason, ": "), Arr.headNonEmpty);

const reasonsIn = ({ settled }: WorkerReply): readonly string[] =>
  pipe(
    Rec.values(settled),
    Arr.map((one) => {
      if (one.kind === "answered") {
        return "answered";
      }
      return kindIn(noAnswerReason(one));
    }),
  );

/** @hime5 oxlint-plugin-decision.test.call-worker.goes-on */
const goesOn = Effect.gen(function* test() {
  const fs = yield* FileSystem.FileSystem;
  const cwd = yield* fs.makeTempDirectoryScoped();
  const asks = [ASK, UNCLONEABLE, ASK];
  const replies = yield* Effect.forEach(asks, askWith(cwd), { concurrency: 1 });
  deepStrictEqual(pipe(replies, Arr.map(reasonsIn)), [[SERVED], ["the worker failed"], [SERVED]]);
});

/** @hime5 oxlint-plugin-decision.test.call-worker.package */
const PACKAGE = new URL("../..", import.meta.url);

const asking = (timeoutMs: number): string => `
  import { noAnswerReason } from "#/ask/index.ts";
  import { callWorker } from "#/call-worker/index.ts";
  import { Effect } from "effect";
  const jobs = [
    { provider: "typesafe", endpoint: "", model: "jev-latest", asks: [${toJson(ASK)}] },
  ];
  const call = { cwd: ".", leftMs: 0, timeoutMs: ${String(timeoutMs)}, jobs };
  const ask = () => console.log(noAnswerReason(Effect.runSync(callWorker(call)).settled.one));
`;

const asksTwice = (timeoutMs: number): string => `${asking(timeoutMs)}
  ask();
  ask();
`;

/** @hime5 oxlint-plugin-decision.test.call-worker.fails-to-start-once */
const FAILS_TO_START_ONCE = `${asking(TIMEOUT_MS)}
  import { syncBuiltinESMExports } from "node:module";
  import threads from "node:worker_threads";
  const { Worker } = threads;
  threads.Worker = class {
    constructor() {
      threads.Worker = Worker;
      syncBuiltinESMExports();
      throw new Error("no thread is left");
    }
  };
  syncBuiltinESMExports();
  const now = Date.now();
  for (const passed of [0, 59_000, 61_000]) {
    Date.now = () => now + passed;
    ask();
  }
`;

const reasonsFrom = Effect.fn(function* reasonsFrom({
  script,
  flags = [],
  env = {},
}: {
  readonly script: string;
  readonly flags?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
}) {
  const path = yield* Path.Path;
  const cwd = yield* path.fromFileUrl(PACKAGE);
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  return yield* spawner.lines(
    ChildProcess.make("node", [...flags, "--input-type=module", "--eval", script], {
      cwd,
      env,
      extendEnv: true,
    }),
  );
});

const cannotStart = Effect.fn(function* test() {
  const reasons = yield* reasonsFrom({
    script: asksTwice(TIMEOUT_MS),
    flags: ["--permission", "--allow-fs-read=*"],
  });
  deepStrictEqual(pipe(reasons, Arr.map(kindIn)), ["the worker failed", "the worker failed"]);
});

const startsAgain = Effect.fn(function* test() {
  const reasons = yield* reasonsFrom({ script: FAILS_TO_START_ONCE });
  deepStrictEqual(pipe(reasons, Arr.map(kindIn)), [
    "the worker failed",
    "the worker failed",
    SERVED,
  ]);
});

/** @hime5 oxlint-plugin-decision.test.call-worker.stuck-for-ms */
const STUCK_FOR_MS = 5000;

/** @hime5 oxlint-plugin-decision.test.call-worker.margin-ms */
const MARGIN_MS = 30_000;

/** @hime5 oxlint-plugin-decision.test.call-worker.blocks-the-first */
const BLOCKS_THE_FIRST = `
  import { threadId } from "node:worker_threads";
  while (threadId === 1);
`;

const isStuck = Effect.fn(function* test() {
  const fs = yield* FileSystem.FileSystem;
  const blocker = yield* fs.makeTempFileScoped({ suffix: ".mjs" });
  yield* fs.writeFileString(blocker, BLOCKS_THE_FIRST);
  const reasons = yield* reasonsFrom({
    script: asksTwice(STUCK_FOR_MS - MARGIN_MS),
    env: { SYNCKIT_EXEC_ARGV: `--import,${blocker}` },
  });
  deepStrictEqual(reasons, ["the worker failed: it did not answer within 5s", SERVED]);
});

layer(nodeServices, { excludeTestServices: true })("the worker", (it) => {
  it.effect("answers the next file after a call that could not reach it", () => goesOn);

  it.effect("gives a reason when it cannot be started", cannotStart);

  it.effect("is started again a minute after it could not start", startsAgain);

  it.effect("is replaced for the next file when it does not answer", isStuck);
});
