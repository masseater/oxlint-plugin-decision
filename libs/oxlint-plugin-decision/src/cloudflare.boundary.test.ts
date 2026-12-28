import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { findingLines, outputOf } from "@r_masseater/oxlint-trial/findings";
import {
  lint,
  lintOnce,
  makeProject,
  pluginFiles,
  writeFiles,
} from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { no, yes, answering, inTurn, replying } from "@r_masseater/oxlint-trial/replies";
import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Order, pipe } from "effect";

import { defineDecisionRule } from "./index.ts";

/** @hime5 oxlint-plugin-decision.test.cloudflare.call-rule */
const callRule = defineDecisionRule({
  id: "any-call",
  target: "call",
  question: "Does this call write personal data to a log?",
  cutoffOffset: -0.1,
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.setup */
const SETUP = { model: "cloudflare/@cf/cloudflare/clef-flash", rules: [callRule] };

/** @hime5 oxlint-plugin-decision.test.cloudflare.files */
const FILES = { "log.js": "console.log(user.email, user.phone);\n" };

/** @hime5 oxlint-plugin-decision.test.cloudflare.two-calls */
const TWO_CALLS = "console.log(user.email);\nconsole.log(user.phone);\n";

/** @hime5 oxlint-plugin-decision.test.cloudflare.yes-line */
const YES_LINE =
  "log.js:1:1: [any-call] cloudflare/@cf/cloudflare/clef-flash answered yes (0.95 >= 0.80): Does this call write personal data to a log? [Error/decision(any-call)]";

const saysYes = answering(yes);

const reportsYes = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(saysYes);
  const run = yield* lintOnce({ files: FILES, setup: SETUP, env });
  strictEqual(run.exit, "failed", outputOf(run));
  deepStrictEqual(findingLines(run), [YES_LINE]);
});

const requestWith = Effect.fn(function* requestWith(extra: Readonly<Record<string, string>>) {
  const { env, requests } = yield* fakeProvider(saysYes);
  yield* lintOnce({ files: FILES, setup: SETUP, env: { ...env, ...extra } });
  const received = yield* requests;
  return pipe(
    received,
    Arr.map(({ path, model, headers, asked }) => ({
      path,
      model,
      authorization: headers["authorization"],
      gateway: headers["cf-aig-gateway-id"],
      collectLog: headers["cf-aig-collect-log"],
      metadata: headers["cf-aig-metadata"],
      types: pipe(
        asked,
        Arr.map(({ type }) => type),
      ),
    })),
  );
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.default-request */
const DEFAULT_REQUEST = {
  path: "/client/v4/accounts/account-id/ai/run/@cf/cloudflare/clef-flash",
  model: "clef-flash",
  authorization: "Bearer cloudflare-token",
  gateway: "default",
  collectLog: "false",
  metadata:
    '{"tool":"oxlint-plugin-decision","repo":"masseater/oxlint-plugin-decision","context":"local"}',
  types: ["noul"],
};

const sendsTheGatewayRequest = Effect.fn(function* test() {
  const sent = yield* requestWith({});
  deepStrictEqual(sent, [DEFAULT_REQUEST]);
});

const enablesLogCollection = Effect.fn(function* test() {
  const sent = yield* requestWith({ CLOUDFLARE_AI_GATEWAY_COLLECT_LOG: "true" });
  deepStrictEqual(sent, [{ ...DEFAULT_REQUEST, collectLog: "true" }]);
});

const refusesAnUnclearSwitch = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(saysYes);
  const run = yield* lintOnce({
    files: FILES,
    setup: SETUP,
    env: { ...env, CLOUDFLARE_AI_GATEWAY_COLLECT_LOG: "maybe" },
  });
  const received = yield* requests;
  deepStrictEqual({ exit: run.exit, received }, { exit: "passed", received: [] });
  assertInclude(run.stderr, "CLOUDFLARE_AI_GATEWAY_COLLECT_LOG");
});

const namesTheCaller = Effect.fn(function* test() {
  const sent = yield* requestWith({
    GITHUB_ACTIONS: "true",
    GITHUB_REPOSITORY: "acme/app",
    CLOUDFLARE_AI_GATEWAY_ID: "team-gateway",
  });
  deepStrictEqual(sent, [
    {
      ...DEFAULT_REQUEST,
      gateway: "team-gateway",
      metadata: '{"tool":"oxlint-plugin-decision","repo":"acme/app","context":"github-actions"}',
    },
  ]);
});

const passesOnNo = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(answering(no));
  const run = yield* lintOnce({ files: FILES, setup: SETUP, env });
  strictEqual(run.exit, "passed", outputOf(run));
  deepStrictEqual(findingLines(run), []);
});

const warnsOnDenied = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(
    replying({
      status: 401,
      json: { success: false, errors: [{ message: "Authentication error" }] },
    }),
  );
  const run = yield* lintOnce({ files: FILES, setup: SETUP, env });
  strictEqual(run.exit, "passed", outputOf(run));
  assertInclude(run.stderr, "http 401: Authentication error");
});

const asksEachMatchWithItsSnippet = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(saysYes);
  const run = yield* lintOnce({ files: { "log.js": TWO_CALLS }, setup: SETUP, env });
  const received = yield* requests;
  const states = pipe(
    received,
    Arr.map(({ state }) => toJson(state)),
    (all) => Arr.sort(all, Order.String),
  );
  deepStrictEqual(states, [
    '{"snippets":{"s0":"console.log(user.email)"}}',
    '{"snippets":{"s0":"console.log(user.phone)"}}',
  ]);
  strictEqual(findingLines(run).length, states.length, outputOf(run));
});

const retriesRateLimits = Effect.fn(function* test() {
  const busy = replying({ status: 429, json: {}, headers: { "retry-after-ms": "10" } });
  const reply = yield* inTurn([busy], saysYes);
  const { env, requests } = yield* fakeProvider(reply);
  const run = yield* lintOnce({ files: FILES, setup: SETUP, env });
  strictEqual(run.exit, "failed", outputOf(run));
  const { length } = yield* requests;
  deepStrictEqual(
    { findings: findingLines(run), requests: length },
    { findings: [YES_LINE], requests: 2 },
  );
});

const stopsAskingOnceTheSpendLimitIsHit = Effect.fn(function* test() {
  const message =
    "Spend limit exceeded: rule 'rule-id' (cost limit 0.11 per 86400s, sliding) for internal-workers-ai @cf/cloudflare/clef-flash";
  const { env, requests } = yield* fakeProvider(
    replying({
      status: 429,
      json: { success: false, result: {}, messages: [], errors: [{ message, code: 2045 }] },
    }),
  );
  const run = yield* lintOnce({
    files: { ...FILES, "other.js": FILES["log.js"] },
    setup: { ...SETUP, ci: "fail" },
    env: { ...env, CI: "true" },
  });
  const { length } = yield* requests;
  deepStrictEqual(
    { exit: run.exit, findings: findingLines(run), requests: length },
    { exit: "passed", findings: [], requests: 1 },
    outputOf(run),
  );
  assertInclude(run.stderr, "http 429: Spend limit exceeded");
});

const asksOnlyTheAddedRule = Effect.fn(function* test() {
  const { env, asked } = yield* fakeProvider(saysYes);
  const cwd = yield* makeProject({ files: FILES, setup: SETUP });
  yield* lint(cwd, { env });
  const question = "Does this call write a phone number to a log?";
  const rules = [callRule, { ...callRule, id: "phone-call", question }];
  yield* writeFiles(cwd, pluginFiles({ setup: { ...SETUP, rules } }));
  const run = yield* lint(cwd, { env });
  const questions = yield* asked;
  deepStrictEqual(
    {
      findings: findingLines(run).length,
      questions: pipe(
        questions,
        Arr.map(({ instructions }) => instructions),
      ),
    },
    {
      findings: 2,
      questions: [
        `Consider only snippet "s0" in state.snippets. ${callRule.question}`,
        `Consider only snippet "s0" in state.snippets. ${question}`,
      ],
    },
    outputOf(run),
  );
});

layer(nodeServices, { excludeTestServices: true })("the cloudflare provider", (it) => {
  it.effect("reports a yes answer", reportsYes);

  it.effect("asks the Workers AI decision model directly", sendsTheGatewayRequest);

  it.effect(
    "enables AI Gateway log collection when CLOUDFLARE_AI_GATEWAY_COLLECT_LOG is true",
    enablesLogCollection,
  );

  it.effect("sends the repository and where it runs to the configured gateway", namesTheCaller);

  it.effect("passes on a no answer", passesOnNo);

  it.effect("warns with the Cloudflare error message", warnsOnDenied);

  it.effect("asks each match with only its own snippet", asksEachMatchWithItsSnippet);

  it.effect("retries a rate limited request", retriesRateLimits);

  it.effect(
    "stops asking without failing CI once the spend limit is hit",
    stopsAskingOnceTheSpendLimitIsHit,
  );

  it.effect("asks only the added rule when the other answers are cached", asksOnlyTheAddedRule);
});

layer(nodeServices, { excludeTestServices: true })("the log switch of AI Gateway", (it) => {
  it.effect("stops every request while it is neither true nor false", refusesAnUnclearSwitch);
});
