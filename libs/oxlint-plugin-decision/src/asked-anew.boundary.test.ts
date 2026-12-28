import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { lint, makeFolder, pluginFiles, writeFiles } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, yes } from "@r_masseater/oxlint-trial/replies";
import { Effect } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

type Files = ReturnType<typeof pluginFiles>;

/** @hime5 oxlint-plugin-decision.test.asked-anew.rule */
const RULE = { ...LOG_RULE, letTheModelReadTheWholeFile: true, context: { scope: "file" } };

/** @hime5 oxlint-plugin-decision.test.asked-anew.source */
const SOURCE = "log(1);\n";

/** @hime5 oxlint-plugin-decision.test.asked-anew.change */
interface Change {
  readonly name: string;
  readonly asked: number;
  readonly rule?: object;
  readonly setup?: object;
  readonly source?: string;
  readonly path?: string;
}

/** @hime5 oxlint-plugin-decision.test.asked-anew.changes */
const CHANGES: readonly Change[] = [
  { name: "nothing", asked: 0 },
  { name: "the question", rule: { question: "Does this call print?" }, asked: 1 },
  { name: "the code", source: "log(2);\n", asked: 1 },
  { name: "the context", source: `${SOURCE}close;\n`, asked: 1 },
  { name: "the model", setup: { model: "typesafe/jev-1.16.0" }, asked: 1 },
  { name: "the provider", setup: { model: "openrouter/typesafe/jev-latest" }, asked: 1 },
  { name: "the address of the provider", path: "/other", asked: 1 },
  { name: "the cutoff", rule: { cutoffOffset: -0.1 }, asked: 0 },
  { name: "the message", rule: { message: "Do not log." }, asked: 0 },
  { name: "the id", rule: { id: "prints" }, asked: 0 },
  { name: "the time for a file", setup: { timeoutMs: 20_000 }, asked: 0 },
];

const filesFor = ({ rule = {}, setup = {}, source = SOURCE }: Partial<Change>): Files => ({
  ...pluginFiles({ setup: { timeoutMs: 10_000, ...setup, rules: [{ ...RULE, ...rule }] } }),
  "a.js": source,
});

const isAsked = Effect.fn(function* test(change: Change) {
  const { env, asked, forget } = yield* fakeProvider(answering(yes));
  const cwd = yield* makeFolder(filesFor({}));
  yield* lint(cwd, { env });
  yield* forget;
  yield* writeFiles(cwd, filesFor(change));
  const address = `${env["TYPESAFE_BASE_URL"] ?? ""}${change.path ?? ""}`;
  const run = yield* lint(cwd, { env: { ...env, TYPESAFE_BASE_URL: address } });
  const { length } = yield* asked;
  deepStrictEqual({ exit: run.exit, asked: length }, { exit: "failed", asked: change.asked });
});

layer(nodeServices, { excludeTestServices: true })("a question answered before", (it) => {
  it.effect.each(CHANGES)("is asked $asked times after a change of $name", isAsked);
});
