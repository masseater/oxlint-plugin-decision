import { toJson } from "@r_masseater/quinvaro";
import { Effect, Latch, Stream, pipe } from "effect";
import type { Scope } from "effect";

import { startOxlint } from "./oxlint.ts";

/** @hime5 oxlint-trial.editor.opened */
interface Opened {
  readonly project: string;
  readonly file: string;
  readonly text: string;
}

/** @hime5 oxlint-trial.editor.server */
interface Server {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
}

const messageOf = (content: object): string => {
  const body = toJson({ jsonrpc: "2.0", ...content });
  return `Content-Length: ${String(body.length)}\r\n\r\n${body}`;
};

const greetingOf = (uri: string): string =>
  messageOf({
    id: 1,
    method: "initialize",
    params: {
      processId: globalThis.process.pid,
      rootUri: uri,
      capabilities: {},
      workspaceFolders: [{ uri, name: "project" }],
      initializationOptions: [
        { workspaceUri: uri, options: { configPath: "oxlint.config.ts", run: "onType" } },
      ],
    },
  });

const openingOf = (uri: string, text: string): string => {
  const textDocument = { uri, languageId: "javascript", version: 1, text };
  const opened = messageOf({ method: "textDocument/didOpen", params: { textDocument } });
  return `${messageOf({ method: "initialized", params: {} })}${opened}`;
};

export const openInEditor = (
  { project, file, text }: Opened,
  server: Server,
): Effect.Effect<void, never, Scope.Scope> =>
  Effect.gen(function* open() {
    const greeted = yield* Latch.make();
    const uri = `file://${project}`;
    const opening = openingOf(`${uri}/${file}`, text);
    const stdin = pipe(
      Stream.make(greetingOf(uri)),
      Stream.concat(Stream.fromEffectDrain(greeted.await)),
      Stream.concat(Stream.succeed(opening)),
      Stream.concat(Stream.never),
    );
    const { output } = yield* startOxlint({ ...server, args: ["--lsp"], stdin });
    yield* output.pipe(
      Stream.runForEach(() => greeted.open),
      Effect.forkScoped,
    );
  });
