import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual } from "@effect/vitest/utils";
import { outputOf } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, no } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, Order, pipe } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.decision-models.files */
const FILES = { "a.js": "log(1);\n" };

/** @hime5 oxlint-plugin-decision.test.decision-models.accepted */
const ACCEPTED = [
  "cloudflare/@cf/cloudflare/clef",
  "cloudflare/@cf/cloudflare/clef-2",
  "cloudflare/@cf/cloudflare/clef-flash",
  "cloudflare/@cf/cloudflare/clef-omni",
  "openrouter/acme/decider_1.5-pro:free",
  "openrouter/~typesafe/jev-latest",
  "typesafe/jev-12.30.14",
  "typesafe/jev-latest",
  "typesafe/jev-preview",
];

/** @hime5 oxlint-plugin-decision.test.decision-models.sent-as */
const SENT_AS = [
  "/api/v1/decisions acme/decider_1.5-pro:free",
  "/api/v1/decisions ~typesafe/jev-latest",
  "/client/v4/accounts/account-id/ai/run/@cf/cloudflare/clef clef",
  "/client/v4/accounts/account-id/ai/run/@cf/cloudflare/clef-2 clef-2",
  "/client/v4/accounts/account-id/ai/run/@cf/cloudflare/clef-flash clef-flash",
  "/client/v4/accounts/account-id/ai/run/@cf/cloudflare/clef-omni clef-omni",
  "/v1/systemone jev-12.30.14",
  "/v1/systemone jev-latest",
  "/v1/systemone jev-preview",
];

const asksEachModel = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(answering(no));
  const run = yield* lintOnce({
    files: FILES,
    setup: { model: ACCEPTED, rules: [LOG_RULE] },
    env,
  });
  const received = yield* requests;
  deepStrictEqual(
    pipe(
      received,
      Arr.map(({ path, model }) => `${path} ${model}`),
      (sent) => Arr.sort(sent, Order.String),
    ),
    SENT_AS,
    outputOf(run),
  );
});

/** @hime5 oxlint-plugin-decision.test.decision-models.refused */
const REFUSED = [
  "typesafe/jev-1.16",
  "typesafe/jev-1.16.0-beta",
  "typesafe/my-jev-latest",
  "typesafe/",
  "cloudflare/@cf/cloudflare/clef-3",
  "cloudflare/my@cf/cloudflare/clef",
  "cloudflare/clef-flash",
  "openrouter/acme",
  "openrouter/acme/",
  "openrouter/acme/model/extra",
  "openrouter/Acme/model",
  "",
];

const refusesTheModel = Effect.fn(function* test(model: string) {
  const { env, requests } = yield* fakeProvider(answering(no));
  const setup = { model, rules: [LOG_RULE] };
  const run = yield* lintOnce({ files: FILES, setup, env, format: "default" });
  const received = yield* requests;
  deepStrictEqual({ exit: run.exit, received }, { exit: "failed", received: [] }, outputOf(run));
  assertInclude(
    outputOf(run),
    'model must be a decision model: "typesafe/jev-latest", "typesafe/jev-preview", "typesafe/jev-<major>.<minor>.<patch>", "cloudflare/@cf/cloudflare/clef", "cloudflare/@cf/cloudflare/clef-2", "cloudflare/@cf/cloudflare/clef-flash" or "cloudflare/@cf/cloudflare/clef-omni", or "openrouter/<vendor>/<model>"',
  );
});

layer(nodeServices, { excludeTestServices: true })("the model", (it) => {
  it.effect("of every accepted name is asked at its provider under that name", asksEachModel);

  it.effect.each(REFUSED)("%j is refused before anything is sent", refusesTheModel);
});
