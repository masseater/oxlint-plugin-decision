import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/node-repo/text";
import { Array as Arr, Effect, FileSystem, Layer, Option, Path, Record as Rec, pipe } from "effect";

import type { DecisionRule } from "#/decision/index.ts";

import {
  FAILED,
  PASSED,
  TIMEOUT,
  callRule,
  lintProject,
  outputOf,
} from "./fixtures.test.support.ts";
import { MockCloudflareLayer, cloudflareEnv, loggedRuns } from "./mock-cloudflare.test.support.ts";
import type { LoggedRun, MockCloudflare } from "./mock-cloudflare.test.support.ts";
import { decisionLines, projectFilesFor, runOxlint, writeProject } from "./oxlint.test.support.ts";
import type { OxlintRun, Services, TestError } from "./oxlint.test.support.ts";

type CloudflareTest<Value = void> = Effect.Effect<Value, TestError, Services | MockCloudflare>;

/** @hime5 oxlint-plugin-decision.test.cloudflare.model */
const MODEL = "@cf/cloudflare/clef-flash";

/** @hime5 oxlint-plugin-decision.test.cloudflare.source */
const SOURCE = "console.log(user.email, user.phone);\n";

/** @hime5 oxlint-plugin-decision.test.cloudflare.yes-line */
const YES_LINE = `log.js:1:1: [any-call] cloudflare/${MODEL} answered yes (0.95 >= 0.80): Does this call write personal data to a log? [Error/decision(any-call)]`;

/** @hime5 oxlint-plugin-decision.test.cloudflare.retried */
const RETRIED = 2;

/** @hime5 oxlint-plugin-decision.test.cloudflare.two-calls */
const TWO_CALLS = "console.log(user.email);\nconsole.log(user.phone);\n";

/** @hime5 oxlint-plugin-decision.test.cloudflare.both */
const BOTH = 2;

const withCloudflare = <Value>(
  effect: Effect.Effect<Value, TestError, MockCloudflare | Services>,
): Effect.Effect<Value, TestError, Services> =>
  MockCloudflareLayer.pipe(
    Layer.build,
    Effect.flatMap((context) => Effect.provideContext(effect, context)),
    Effect.scoped,
  );

const lintWith = (
  token: string,
  extraEnv: Readonly<Record<string, string>> = {},
): CloudflareTest<OxlintRun> =>
  Effect.gen(function* lint() {
    const env = yield* cloudflareEnv(token);
    return yield* lintProject({
      files: { "log.js": SOURCE },
      options: { model: `cloudflare/${MODEL}`, rules: [callRule] },
      env: { ...env, ...extraEnv },
    });
  });

/** @hime5 oxlint-plugin-decision.test.cloudflare.reports-yes */
const reportsYes = Effect.gen(function* test() {
  const run = yield* lintWith("yes");
  strictEqual(run.status, FAILED, outputOf(run));
  deepStrictEqual(decisionLines(run), [YES_LINE]);
});

const summaryOf = ({ url, authorization, gateway, collectLog, body }: LoggedRun): object => ({
  url,
  authorization,
  gateway,
  collectLog,
  model: body.model,
  types: pipe(
    Rec.values(body.questions),
    Arr.map(({ type }) => type),
  ),
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.sends-gateway-request */
const sendsTheGatewayRequest = Effect.gen(function* test() {
  yield* lintWith("yes");
  const runs = yield* loggedRuns;
  deepStrictEqual(
    pipe(Arr.head(runs), Option.map(summaryOf)),
    Option.some({
      url: `/client/v4/accounts/account-id/ai/run/${MODEL}`,
      authorization: "Bearer yes",
      gateway: "default",
      collectLog: "false",
      model: "clef-flash",
      types: ["noul"],
    }),
  );
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.enables-log-collection */
const enablesLogCollection = Effect.gen(function* test() {
  yield* lintWith("yes", { CLOUDFLARE_AI_GATEWAY_COLLECT_LOG: "true" });
  const runs = yield* loggedRuns;
  deepStrictEqual(
    pipe(
      runs,
      Arr.map(({ collectLog }) => collectLog),
    ),
    ["true"],
  );
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.names-caller */
const namesTheCaller = Effect.gen(function* test() {
  yield* lintWith("yes", {
    GITHUB_ACTIONS: "true",
    GITHUB_REPOSITORY: "acme/app",
    CLOUDFLARE_AI_GATEWAY_ID: "team-gateway",
  });
  const runs = yield* loggedRuns;
  deepStrictEqual(
    pipe(
      runs,
      Arr.map(({ gateway, metadata }) => ({ gateway, metadata })),
    ),
    [
      {
        gateway: "team-gateway",
        metadata: toJson({
          tool: "oxlint-plugin-decision",
          repo: "acme/app",
          context: "github-actions",
        }),
      },
    ],
  );
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.passes-on-no */
const passesOnNo = Effect.gen(function* test() {
  const run = yield* lintWith("no");
  strictEqual(run.status, PASSED, outputOf(run));
  deepStrictEqual(decisionLines(run), []);
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.warns-on-denied */
const warnsOnDenied = Effect.gen(function* test() {
  const run = yield* lintWith("denied");
  strictEqual(run.status, PASSED, outputOf(run));
  assertInclude(run.stderr, "http 401: Authentication error");
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.retries-rate-limits */
const retriesRateLimits = Effect.gen(function* test() {
  const run = yield* lintWith("busy");
  strictEqual(run.status, FAILED, outputOf(run));
  deepStrictEqual(decisionLines(run), [YES_LINE]);
  const runs = yield* loggedRuns;
  strictEqual(runs.length, RETRIED);
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.one-request */
const ONE_REQUEST = 1;

/** @hime5 oxlint-plugin-decision.test.cloudflare.stops-at-spend-limit */
const stopsAskingOnceTheSpendLimitIsHit = Effect.gen(function* test() {
  const env = yield* cloudflareEnv("spent");
  const run = yield* lintProject({
    files: { "log.js": SOURCE, "other.js": SOURCE },
    options: { ci: "fail", model: `cloudflare/${MODEL}`, rules: [callRule] },
    env: { ...env, CI: "true" },
  });
  strictEqual(run.status, PASSED, outputOf(run));
  deepStrictEqual(decisionLines(run), []);
  assertInclude(run.stderr, "http 429: Spend limit exceeded");
  strictEqual((yield* loggedRuns).length, ONE_REQUEST);
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.asks-each-match */
const asksEachMatchWithItsSnippet = Effect.gen(function* test() {
  const env = yield* cloudflareEnv("yes");
  const run = yield* lintProject({
    files: { "log.js": TWO_CALLS },
    options: { model: `cloudflare/${MODEL}`, rules: [callRule] },
    env,
  });
  strictEqual(decisionLines(run).length, BOTH, outputOf(run));
  strictEqual((yield* loggedRuns).length, BOTH);
});

/** @hime5 oxlint-plugin-decision.test.cloudflare.other-rule */
const otherRule = {
  ...callRule,
  id: "phone-call",
  question: "Does this call write a phone number to a log?",
};

const questionsOf = (runs: readonly LoggedRun[]): readonly string[] =>
  pipe(
    runs,
    Arr.flatMap(({ body }) => Rec.values(body.questions)),
    Arr.map(({ instructions }) => instructions),
  );

/** @hime5 oxlint-plugin-decision.test.cloudflare.cloudflare-model */
const CLOUDFLARE_MODEL = `cloudflare/${MODEL}`;

const rewriteConfig = (
  cwd: string,
  rules: readonly DecisionRule[],
): Effect.Effect<void, TestError, Services> =>
  Effect.gen(function* rewrite() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const files = yield* projectFilesFor({ model: CLOUDFLARE_MODEL, rules }, {});
    const write = ([name, content]: readonly [string, string]): Effect.Effect<void, TestError> =>
      fs.writeFileString(path.join(cwd, name), content);
    yield* Effect.forEach(Rec.toEntries(files), write, { concurrency: 1, discard: true });
  });

/** @hime5 oxlint-plugin-decision.test.cloudflare.asks-only-added-rule */
const asksOnlyTheAddedRule = Effect.scoped(
  Effect.gen(function* test() {
    const env = yield* cloudflareEnv("yes");
    const cwd = yield* writeProject({ "log.js": SOURCE });
    const lint = runOxlint({
      cwd,
      args: ["--format", "unix", "-c", "oxlint.config.ts", "log.js"],
      env,
    });
    yield* rewriteConfig(cwd, [callRule]).pipe(Effect.andThen(lint));
    yield* rewriteConfig(cwd, [callRule, otherRule]);
    const run = yield* lint;
    strictEqual(decisionLines(run).length, BOTH, outputOf(run));
    const asked = yield* loggedRuns.pipe(Effect.map(questionsOf));
    strictEqual(asked.length, BOTH);
    assertInclude(
      Option.getOrElse(Arr.last(asked), () => ""),
      otherRule.question,
    );
  }),
);

layer(nodeServices, { excludeTestServices: true })("the cloudflare provider", (it) => {
  it.effect("reports a yes answer", () => withCloudflare(reportsYes), TIMEOUT);

  it.effect(
    "asks the Workers AI decision model directly",
    () => withCloudflare(sendsTheGatewayRequest),
    TIMEOUT,
  );

  it.effect(
    "enables AI Gateway log collection when CLOUDFLARE_AI_GATEWAY_COLLECT_LOG is true",
    () => withCloudflare(enablesLogCollection),
    TIMEOUT,
  );

  it.effect(
    "sends the repository and where it runs to the configured gateway",
    () => withCloudflare(namesTheCaller),
    TIMEOUT,
  );

  it.effect("passes on a no answer", () => withCloudflare(passesOnNo), TIMEOUT);

  it.effect(
    "warns with the Cloudflare error message",
    () => withCloudflare(warnsOnDenied),
    TIMEOUT,
  );

  it.effect(
    "asks each match with only its own snippet",
    () => withCloudflare(asksEachMatchWithItsSnippet),
    TIMEOUT,
  );

  it.effect("retries a rate limited request", () => withCloudflare(retriesRateLimits), TIMEOUT);

  it.effect(
    "stops asking without failing CI once the spend limit is hit",
    () => withCloudflare(stopsAskingOnceTheSpendLimitIsHit),
    TIMEOUT,
  );

  it.effect(
    "asks only the added rule when the other answers are cached",
    () => withCloudflare(asksOnlyTheAddedRule),
    TIMEOUT,
  );
});
