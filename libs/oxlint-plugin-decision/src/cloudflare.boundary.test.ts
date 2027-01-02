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
import { no, yes, answering, replying } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, pipe } from "effect";

import { CALL_RULE } from "./call-rule.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.cloudflare.setup */
const SETUP = { model: "cloudflare/@cf/cloudflare/clef-flash", rules: [CALL_RULE] };

/** @hime5 oxlint-plugin-decision.test.cloudflare.files */
const FILES = { "log.js": "console.log(user.email, user.phone);\n" };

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

const takesBlankForUnset = Effect.fn(function* test() {
  const sent = yield* requestWith({
    CLOUDFLARE_AI_GATEWAY_ID: " ",
    CLOUDFLARE_AI_GATEWAY_COLLECT_LOG: " \n",
  });
  deepStrictEqual(sent, [DEFAULT_REQUEST]);
});

const enablesLogCollection = Effect.fn(function* test() {
  const sent = yield* requestWith({ CLOUDFLARE_AI_GATEWAY_COLLECT_LOG: "true" });
  deepStrictEqual(sent, [{ ...DEFAULT_REQUEST, collectLog: "true" }]);
});

const trimsTheVariables = Effect.fn(function* test() {
  const sent = yield* requestWith({
    CLOUDFLARE_API_TOKEN: " cloudflare-token\n",
    CLOUDFLARE_ACCOUNT_ID: " account-id\n",
    CLOUDFLARE_AI_GATEWAY_COLLECT_LOG: " true\n",
  });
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

const sendsOpenRouterThroughTheGateway = Effect.fn(function* test() {
  const { env, requests } = yield* fakeProvider(saysYes);
  const setup = { ...SETUP, model: "openrouter/acme/decider" };
  yield* lintOnce({ files: FILES, setup, env });
  const received = yield* requests;
  deepStrictEqual(
    pipe(
      received,
      Arr.map(({ headers }) => ({
        openRouter: headers["authorization"],
        gateway: headers["cf-aig-authorization"],
        collectLog: headers["cf-aig-collect-log"],
        metadata: headers["cf-aig-metadata"],
      })),
    ),
    [
      {
        openRouter: "Bearer openrouter-key",
        gateway: "Bearer cloudflare-token",
        collectLog: DEFAULT_REQUEST.collectLog,
        metadata: DEFAULT_REQUEST.metadata,
      },
    ],
  );
});

const passesOnNo = Effect.fn(function* test() {
  const { env } = yield* fakeProvider(answering(no));
  const run = yield* lintOnce({ files: FILES, setup: SETUP, env });
  strictEqual(run.exit, "passed", outputOf(run));
  deepStrictEqual(findingLines(run), []);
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
  const rules = [CALL_RULE, { ...CALL_RULE, id: "phone-call", question }];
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
        `Consider only snippet "s0" in state.snippets. ${CALL_RULE.question}`,
        `Consider only snippet "s0" in state.snippets. ${question}`,
      ],
    },
    outputOf(run),
  );
});

layer(nodeServices, { excludeTestServices: true })("the cloudflare provider", (it) => {
  it.effect("reports a yes answer", reportsYes);

  it.effect("asks the Workers AI decision model directly", sendsTheGatewayRequest);

  it.effect("takes a blank setting for one that is not set", takesBlankForUnset);

  it.effect("reads the variables without the space around them", trimsTheVariables);

  it.effect(
    "enables AI Gateway log collection when CLOUDFLARE_AI_GATEWAY_COLLECT_LOG is true",
    enablesLogCollection,
  );

  it.effect("sends the repository and where it runs to the configured gateway", namesTheCaller);

  it.effect(
    "carries the token of the gateway next to the key of OpenRouter",
    sendsOpenRouterThroughTheGateway,
  );

  it.effect("passes on a no answer", passesOnNo);

  it.effect(
    "stops asking without failing CI once the spend limit is hit",
    stopsAskingOnceTheSpendLimitIsHit,
  );

  it.effect("asks only the added rule when the other answers are cached", asksOnlyTheAddedRule);
});

layer(nodeServices, { excludeTestServices: true })("the log switch of AI Gateway", (it) => {
  it.effect("stops every request while it is neither true nor false", refusesAnUnclearSwitch);
});
