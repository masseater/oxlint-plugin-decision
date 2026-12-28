import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { openInEditor } from "@r_masseater/oxlint-trial/editor";
import { makeProject } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { yes, answering } from "@r_masseater/oxlint-trial/replies";
import { savedAnswersIn } from "@r_masseater/oxlint-trial/saved-answers";
import { Array as Arr, Effect, FileSystem, Schedule } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

const workspace = Effect.fn(function* test() {
  const fs = yield* FileSystem.FileSystem;
  const text = "log(1);\n";
  const { env } = yield* fakeProvider(answering(yes));
  const project = yield* makeProject({ files: { "a.js": text }, setup: { rules: [LOG_RULE] } });
  const folder = yield* fs.makeTempDirectoryScoped();
  yield* openInEditor({ project, file: "a.js", text }, { cwd: folder, env });
  yield* fs
    .exists(savedAnswersIn(project).file)
    .pipe(
      Effect.repeat({ until: (found) => found, schedule: Schedule.spaced("50 millis") }),
      Effect.timeout("30 seconds"),
    );
  const left = yield* fs.readDirectory(folder);
  deepStrictEqual(left, Arr.empty<string>());
});

layer(nodeServices, { excludeTestServices: true })("in an editor", (it) => {
  it.effect("answers are saved in the project of the open file", workspace);
});
