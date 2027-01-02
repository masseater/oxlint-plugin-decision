import { make } from "@effect/platform-node/NodeSocketServer";
import { Effect } from "effect";
import type { Scope } from "effect";
import { NetAddress } from "effect/net";

export const rawServer: (answer: string) => Effect.Effect<string, never, Scope.Scope> = Effect.fn(
  function* rawServer(answer) {
    const { address, run } = yield* make({ host: "127.0.0.1", port: 0 });
    const answering = run(
      Effect.fnUntraced(function* respond(socket) {
        const { pull } = yield* socket.reader;
        const { write } = yield* socket.writer;
        yield* pull;
        yield* write(answer);
        return yield* Effect.forever(pull);
      }, Effect.scoped),
    );
    yield* Effect.forkScoped(answering);
    return NetAddress.formatUrlUnsafe(address);
  },
  Effect.orDie,
);
