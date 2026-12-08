import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, FileSystem, Path, String as Str, pipe } from "effect";

import { TIMEOUT } from "./fixtures.test.support.ts";
import { packageRoot } from "./oxlint.test.support.ts";

/**
 * Text that shows source code calls a chat-completions model.
 * @hime5 oxlint-plugin-decision.test.decision-models-only.chat-markers
 */
const CHAT_MARKERS = ["chat/completions", 'role: "user"', 'role: "system"'] as const;

/**
 * File names of tests and test support, left out of the scan.
 * @hime5 oxlint-plugin-decision.test.decision-models-only.test-file
 */
const TEST_FILE = /\.test(?:\.support)?\.ts$/u;

/** Tells whether a file is plugin source rather than a test. */
const isSource = (file: string): boolean => Str.endsWith(".ts")(file) && !TEST_FILE.test(file);

/** Tells whether source text calls a chat-completions model. */
const callsChat = (text: string): boolean =>
  pipe(
    CHAT_MARKERS,
    Arr.some((marker) => Str.includes(marker)(text)),
  );

/**
 * Checks that no plugin source calls a chat model, since the plugin uses decision models only.
 * @hime5 oxlint-plugin-decision.test.decision-models-only.chat-calls-in-source
 */
const chatCallsInSource = Effect.gen(function* test() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* packageRoot;
  const src = path.join(root, "src");
  const entries = yield* fs.readDirectory(src, { recursive: true });
  const sources = pipe(entries, Arr.filter(isSource));
  const texts = yield* Effect.forEach(
    sources,
    (file) => Effect.map(fs.readFileString(path.join(src, file)), (text) => [file, text] as const),
    { concurrency: 1 },
  );
  deepStrictEqual(
    pipe(
      texts,
      Arr.filter(([, text]) => callsChat(text)),
      Arr.map(([file]) => file),
    ),
    [],
  );
});

layer(nodeServices, { excludeTestServices: true })("decision models only", (it) => {
  it.effect("has no chat-completions call in the plugin source", () => chatCallsInSource, TIMEOUT);
});
