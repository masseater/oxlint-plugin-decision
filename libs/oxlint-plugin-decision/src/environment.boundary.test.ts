import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { outputOf, placesIn } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { yes, answering } from "@r_masseater/oxlint-trial/replies";
import { Effect } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

const notInCi = Effect.fn(function* test(value: string) {
  const { env } = yield* fakeProvider(answering(yes));
  const run = yield* lintOnce({
    files: { "a.js": "log(1);\nlog(2);\n" },
    setup: { rules: [LOG_RULE] },
    env: { ...env, CI: value },
  });
  deepStrictEqual(placesIn(run), ["a.js:1:1", "a.js:2:1"], outputOf(run));
});

layer(nodeServices, { excludeTestServices: true })("a decision model", (it) => {
  it.effect.each(["false", "0"])("is asked when CI is %s", notInCi);
});
