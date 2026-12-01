import {
  Array as Arr,
  Config,
  Effect,
  FileSystem,
  Option,
  Path,
  Stream,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
  Function as Fn,
} from "effect";
import type { Scope } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process";

import strictPlugin from "./strict.ts";

const DATA_FIRST_ARITY = 2;
const DATA_FIRST_ARITY_3 = 3;

/** @internal */
export type Services = FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner;

/** @internal */
export type Env = Readonly<Record<string, string>>;

/** @internal */
export interface Run {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** @internal */
export const TIMEOUT = 120_000;
/** @internal */
export const PASSED = 0;
/** @internal */
export const FAILED = 1;

const presetsRoot = Path.Path.pipe(
  Effect.map((path) => path.resolve(import.meta.dirname, "..", "..")),
);

/** @internal */
export const fromRoot = (...segments: readonly string[]): Effect.Effect<string, never, Path.Path> =>
  Effect.gen(function* join() {
    const path = yield* Path.Path;
    const root = yield* presetsRoot;
    return path.join(root, ...segments);
  });

const textOf = <Err, Req>(
  stream: Stream.Stream<Uint8Array, Err, Req>,
): Effect.Effect<string, Err, Req> => stream.pipe(Stream.decodeText(), Stream.mkString);

/** @internal */
export const oxlint: {
  (args: readonly string[], env: Env): (cwd: string) => Effect.Effect<Run, PlatformError, Services>;
  (cwd: string, args: readonly string[], env: Env): Effect.Effect<Run, PlatformError, Services>;
} = Fn.dual(
  DATA_FIRST_ARITY_3,
  (cwd: string, args: readonly string[], env: Env): Effect.Effect<Run, PlatformError, Services> =>
    Effect.scoped(
      Effect.gen(function* run() {
        const bin = yield* fromRoot("node_modules", "oxlint", "bin", "oxlint");
        const PATH = yield* Effect.orDie(Config.String("PATH"));
        const coverage = yield* Config.String("NODE_V8_COVERAGE").pipe(Config.option, Effect.orDie);
        const handle = yield* ChildProcess.make(bin, args, {
          cwd,
          env: {
            PATH,
            ...Option.match(coverage, {
              onNone: () => ({}),
              onSome: (dir) => ({ NODE_V8_COVERAGE: dir }),
            }),
            ...env,
          },
          extendEnv: false,
        });
        const [stdout, stderr, status] = yield* Effect.all(
          [textOf(handle.stdout), textOf(handle.stderr), handle.exitCode],
          { concurrency: "unbounded" },
        );
        return { stdout, stderr, status: Number(status) };
      }),
    ),
);

/** @internal */
export const tempProject = (
  files: Env,
): Effect.Effect<string, PlatformError, Services | Scope.Scope> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const dir = yield* fs.makeTempDirectoryScoped({ prefix: "decision-presets-" });
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([name, content]) => fs.writeFileString(path.join(dir, name), content),
      { concurrency: 1 },
    );
    return dir;
  });

const encodeJson = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

/** @internal */
export const toJson = (value: unknown): string =>
  Option.getOrElse(encodeJson(value), () => String(value));

/** @internal */
export const configSource = (config: object): string => `export default ${toJson(config)};\n`;

/** @internal */
export const PLUGIN_NAME = strictPlugin.meta.name;

/** @internal */
export const EXAMPLE_FILES = ["fail.js", "pass.js"] as const;

/** @internal */
export const exampleFiles: Effect.Effect<Env, PlatformError, Services> = Effect.gen(
  function* read() {
    const fs = yield* FileSystem.FileSystem;
    const contents = yield* Effect.all(
      pipe(
        EXAMPLE_FILES,
        Arr.map((name) =>
          Effect.flatMap(fromRoot("fixtures", "presets", name), (file) => fs.readFileString(file)),
        ),
      ),
      { concurrency: 1 },
    );
    return Rec.fromEntries(Arr.zip(EXAMPLE_FILES, contents));
  },
);

/** @internal */
export const reportedLines: {
  (plugin: string): (run: Run) => readonly string[];
  (run: Run, plugin: string): readonly string[];
} = Fn.dual(DATA_FIRST_ARITY, (run: Run, plugin: string): readonly string[] =>
  pipe(
    Str.split(run.stdout, "\n"),
    Arr.filter((line) => Str.includes(`/${plugin}(`)(line)),
  ),
);

/** @internal */
export const enabled: {
  (rules: readonly { readonly id: string }[]): (plugin: string) => Readonly<Record<string, string>>;
  (plugin: string, rules: readonly { readonly id: string }[]): Readonly<Record<string, string>>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (plugin: string, rules: readonly { readonly id: string }[]): Readonly<Record<string, string>> =>
    Rec.fromEntries(
      pipe(
        rules,
        Arr.map(({ id }) => [`${plugin}/${id}`, "error"]),
      ),
    ),
);

/** @internal */
export const LIVE_MODEL = "typesafe/jev-latest";

const FORWARDED = [
  "HTTPS_PROXY",
  "https_proxy",
  "NO_PROXY",
  "no_proxy",
  "NODE_EXTRA_CA_CERTS",
  "NODE_USE_ENV_PROXY",
  "SSL_CERT_FILE",
] as const;

/** @internal */
export const forwardedEnv: Effect.Effect<Env> = Effect.map(
  pipe(
    FORWARDED,
    Arr.map((name) => Config.option(Config.String(name)).pipe(Effect.orDie)),
    Effect.all,
  ),
  (values) =>
    Rec.fromEntries(
      pipe(
        Arr.zip(FORWARDED, values),
        Arr.flatMap(([name, value]) =>
          Option.match(value, { onNone: () => [], onSome: (found) => [[name, found] as const] }),
        ),
      ),
    ),
);

const ID_END = "]";

const LINE_START = 0;

/** @internal */
export const headOf = (line: string): string =>
  Option.match(Str.indexOf(ID_END)(line), {
    onNone: () => "",
    onSome: (end) => Str.slice(LINE_START, end + ID_END.length)(line),
  });

/** @internal */
export const outputOf = (run: Run): string => `${run.stdout}${run.stderr}`;
