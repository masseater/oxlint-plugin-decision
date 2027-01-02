import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { NODE_MODULES_DIRECTORY } from "@r_masseater/glossary";
import {
  Array as Arr,
  Config,
  Effect,
  Layer,
  Option,
  Path,
  Record as Rec,
  Stream,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { ChildProcess } from "effect/process";

/** @hime5 oxlint-trial.oxlint.call */
interface OxlintCall {
  readonly cwd: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly stdin?: Stream.Stream<string>;
}

/** @hime5 oxlint-trial.oxlint.run */
interface OxlintRun {
  readonly exit: string;
  readonly stdout: string;
  readonly stderr: string;
}

/** @hime5 oxlint-trial.oxlint.started */
interface StartedOxlint {
  readonly output: Stream.Stream<string>;
  readonly ended: Effect.Effect<OxlintRun>;
  readonly kill: Effect.Effect<void>;
}

/** @hime5 oxlint-trial.oxlint.passed-env */
const PASSED_ENV = [
  "PATH",
  "HOME",
  "HTTPS_PROXY",
  "https_proxy",
  "NO_PROXY",
  "no_proxy",
  "NODE_EXTRA_CA_CERTS",
  "NODE_USE_ENV_PROXY",
  "SSL_CERT_FILE",
  "NODE_V8_COVERAGE",
];

/** @hime5 oxlint-trial.oxlint.inherited-env */
const inheritedEnv = Effect.forEach(
  PASSED_ENV,
  (name) =>
    Config.option(Config.String(name)).pipe(
      Effect.map(Option.map((value) => [name, value] as const)),
    ),
  { concurrency: 1 },
).pipe(Effect.map((entries) => pipe(entries, Arr.getSomes, Rec.fromEntries)));

/** @hime5 oxlint-trial.oxlint.exits */
const EXITS = ["passed", "failed"];

const exitOf = (code: number): string => EXITS[code] ?? `exited with ${String(code)}`;

const start = Effect.fn(function* start({ cwd, args, env, stdin = Stream.empty }: OxlintCall) {
  const path = yield* Path.Path;
  const bin = path.join(
    import.meta.dirname,
    "..",
    NODE_MODULES_DIRECTORY,
    "oxlint",
    "bin",
    "oxlint",
  );
  const inherited = yield* inheritedEnv;
  return yield* ChildProcess.make(bin, args, {
    cwd,
    env: { ...inherited, ...env },
    extendEnv: false,
    stdin: Stream.encodeText(stdin),
  });
});

export const startOxlint: (call: OxlintCall) => Effect.Effect<StartedOxlint, never, Scope.Scope> =
  Effect.fn(function* startOxlint(call) {
    const node = yield* Layer.build(nodeServices);
    const process = yield* start(call).pipe(Effect.provideContext(node));
    const output = process.stdout.pipe(Stream.decodeText(), Stream.orDie);
    const ended = Effect.all(
      {
        stdout: Stream.mkString(output),
        stderr: process.stderr.pipe(Stream.decodeText(), Stream.mkString),
        exit: process.exitCode.pipe(Effect.map(exitOf)),
      },
      { concurrency: "unbounded" },
    );
    return {
      output,
      ended: Effect.orDie(ended),
      kill: process.kill({ killSignal: "SIGKILL" }).pipe(Effect.orDie),
    };
  }, Effect.orDie);
