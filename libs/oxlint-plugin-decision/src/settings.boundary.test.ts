import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual } from "@effect/vitest/utils";
import { explanationsIn } from "@r_masseater/oxlint-trial/explanations";
import { findingLines, outputOf } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, yes } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, pipe } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.settings.files */
const FILES = { "a.js": "log(12345);\n" };

/** @hime5 oxlint-plugin-decision.test.settings.in-code */
const IN_CODE = {
  name: "team",
  ci: "off",
  model: "typesafe/jev-1.14.0",
  maxSnippetChars: 4000,
  explain: false,
  rules: [LOG_RULE],
};

/** @hime5 oxlint-plugin-decision.test.settings.of-the-project */
const OF_THE_PROJECT = {
  ci: "skip",
  model: "typesafe/jev-latest",
  maxSnippetChars: 5,
  explain: "json",
};

const askedWith = Effect.fn(function* askedWith(settings: object, ci: string) {
  const { env, requests } = yield* fakeProvider(answering(yes));
  const setup = IN_CODE;
  const run = yield* lintOnce({ files: FILES, setup, settings, env: { ...env, CI: ci } });
  const received = yield* requests;
  return {
    explained: explanationsIn(run).length,
    sent: pipe(
      received,
      Arr.map(({ model, state }) => ({ model, state })),
    ),
  };
});

const overridesTheCode = Effect.fn(function* test() {
  const asked = yield* askedWith({ team: OF_THE_PROJECT }, "true");
  deepStrictEqual(asked, {
    explained: 1,
    sent: [{ model: "jev-latest", state: { snippets: { s0: "log(1/* ...truncated */" } } }],
  });
});

const leavesOthersAlone = Effect.fn(function* test() {
  const asked = yield* askedWith({ decision: OF_THE_PROJECT }, "");
  deepStrictEqual(asked, {
    explained: 0,
    sent: [{ model: "jev-1.14.0", state: { snippets: { s0: "log(12345)" } } }],
  });
});

/** @hime5 oxlint-plugin-decision.test.settings.refused */
const REFUSED = [
  {
    settings: { timeoutMs: 0 },
    reason: "Expected a value greater than or equal to 1",
    place: 'at ["timeoutMs"]',
  },
  { settings: { timeoutMs: 1.5 }, reason: "Expected an integer", place: 'at ["timeoutMs"]' },
  { settings: { timeoutMs: "1000" }, reason: "Expected number", place: 'at ["timeoutMs"]' },
  {
    settings: { maxSnippetChars: 0 },
    reason: "Expected a value greater than or equal to 1",
    place: 'at ["maxSnippetChars"]',
  },
  { settings: { ci: "on" }, reason: 'Expected "off" | "skip" | "fail"', place: 'at ["ci"]' },
  { settings: { explain: "yaml" }, reason: 'Expected "text" | "json"', place: 'at ["explain"]' },
  { settings: { model: [] }, reason: "Missing key", place: 'at ["model"]' },
  { settings: { apiKey: "key" }, reason: "Expected no excess property", place: 'at ["apiKey"]' },
  { settings: "fail", reason: "Expected object", place: "" },
] as const;

const refuses = Effect.fn(function* test({ settings, reason, place }: (typeof REFUSED)[number]) {
  const { env, requests } = yield* fakeProvider(answering(yes));
  const run = yield* lintOnce({
    files: FILES,
    setup: IN_CODE,
    settings: { team: settings },
    env,
    format: "default",
  });
  const received = yield* requests;
  deepStrictEqual({ exit: run.exit, received }, { exit: "failed", received: [] }, outputOf(run));
  assertInclude(outputOf(run), `oxlint-plugin-decision: invalid settings: ${reason}`);
  assertInclude(outputOf(run), place);
});

/** @hime5 oxlint-plugin-decision.test.settings.smallest */
const SMALLEST = [
  { settings: { maxSnippetChars: 1 }, snippets: ["l/* ...truncated */"] },
  { settings: { maxSnippetChars: 9 }, snippets: ["log(12345/* ...truncated */"] },
  { settings: { maxSnippetChars: 10 }, snippets: ["log(12345)"] },
] as const;

const cutsTheSnippet = Effect.fn(function* test({ settings, snippets }: (typeof SMALLEST)[number]) {
  const { env, asked } = yield* fakeProvider(answering(yes));
  const run = yield* lintOnce({
    files: FILES,
    setup: IN_CODE,
    settings: { team: settings },
    env,
  });
  const questions = yield* asked;
  deepStrictEqual(
    {
      reported: findingLines(run).length,
      snippets: pipe(
        questions,
        Arr.map(({ snippet }) => snippet),
      ),
    },
    { reported: 1, snippets },
  );
});

layer(nodeServices, { excludeTestServices: true })("the settings of a project", (it) => {
  it.effect("override the options in the plugin file", overridesTheCode);

  it.effect("are read only under the name of the plugin", leavesOthersAlone);

  it.effect.each(REFUSED)("stop the run when they are %o", refuses);

  it.effect.each(SMALLEST)("cut a snippet longer than $settings.maxSnippetChars", cutsTheSnippet);
});
