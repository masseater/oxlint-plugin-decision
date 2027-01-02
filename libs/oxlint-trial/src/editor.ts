import { toJson } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Effect,
  Latch,
  Queue,
  Schema,
  Stream,
  String as Str,
  SubscriptionRef,
  pipe,
} from "effect";
import type { Scope } from "effect";

import { startOxlint } from "./oxlint.ts";

/** @hime5 oxlint-trial.editor.server */
interface Server {
  readonly project: string;
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
}

/** @hime5 oxlint-trial.editor.editor */
interface Editor {
  readonly open: (file: string, text: string) => Effect.Effect<readonly string[]>;
}

/** @hime5 oxlint-trial.editor.header */
const HEADER = "Content-Length: ";

/** @hime5 oxlint-trial.editor.header-end */
const HEADER_END = "\r\n\r\n";

/** @hime5 oxlint-trial.editor.diagnostic */
const Diagnostic = Schema.Struct({ message: Schema.String });

/** @hime5 oxlint-trial.editor.published */
const Published = Schema.Struct({
  params: Schema.Struct({
    uri: Schema.String,
    diagnostics: Schema.Array(Diagnostic),
  }),
});

const decodePublished = Schema.decodeOption(Schema.fromJsonString(Published));

/** @hime5 oxlint-trial.editor.encoder */
const encoder = new TextEncoder();

const messageOf = (content: object): string => {
  const body = toJson({ jsonrpc: "2.0", ...content });
  return `${HEADER}${String(encoder.encode(body).length)}${HEADER_END}${body}`;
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

const publishedIn = (output: string): readonly (typeof Published.Type)["params"][] =>
  pipe(
    Str.split(output, HEADER),
    Arr.flatMap(Str.split(HEADER_END)),
    Arr.map((body) => decodePublished(body)),
    Arr.getSomes,
    Arr.map(({ params }) => params),
  );

const messagesAbout = (
  outputs: Stream.Stream<string>,
  uri: string,
): Effect.Effect<readonly string[]> =>
  outputs.pipe(
    Stream.flatMap((output) => Stream.fromIterable(publishedIn(output))),
    Stream.filter((published) => published.uri === uri),
    Stream.runHead,
    Effect.flatMap(Effect.fromOption),
    Effect.map(({ diagnostics }) =>
      pipe(
        diagnostics,
        Arr.map(({ message }) => message),
      ),
    ),
    Effect.timeout("60 seconds"),
    Effect.orDie,
  );

export const startEditor: (server: Server) => Effect.Effect<Editor, never, Scope.Scope> = Effect.fn(
  function* startEditor({ project, ...server }) {
    const uri = `file://${project}`;
    const typed = yield* Queue.unbounded<string>();
    const printed = yield* SubscriptionRef.make("");
    const { output } = yield* startOxlint({
      ...server,
      args: ["--lsp"],
      stdin: Stream.fromQueue(typed),
    });
    const greeted = yield* Latch.make();
    yield* output.pipe(
      Stream.runForEach((text) =>
        Effect.andThen(
          SubscriptionRef.update(printed, (before) => `${before}${text}`),
          greeted.open,
        ),
      ),
      Effect.forkScoped,
    );
    yield* Queue.offer(typed, greetingOf(uri));
    yield* greeted.await;
    yield* Queue.offer(typed, messageOf({ method: "initialized", params: {} }));
    return {
      open: (file, text): Effect.Effect<readonly string[]> => {
        const textDocument = { uri: `${uri}/${file}`, languageId: "javascript", version: 1, text };
        const opened = messageOf({ method: "textDocument/didOpen", params: { textDocument } });
        return Effect.andThen(
          Queue.offer(typed, opened),
          messagesAbout(SubscriptionRef.changes(printed), textDocument.uri),
        );
      },
    };
  },
);
