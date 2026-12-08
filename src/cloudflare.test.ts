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

/** A test effect that runs against the mock Cloudflare API. */
type CloudflareTest<Value = void> = Effect.Effect<Value, TestError, Services | MockCloudflare>;

/**
 * Workers AI decision model the cases configure.
 * @hime5 oxlint-plugin-decision.test.cloudflare.model
 */
const MODEL = "@cf/cloudflare/clef-flash";

/**
 * Source with one call that logs personal data, the match the decision rule asks about.
 * @hime5 oxlint-plugin-decision.test.cloudflare.source
 */
const SOURCE = "console.log(user.email, user.phone);\n";

/**
 * Finding oxlint prints when the model answers yes for the logged call.
 * @hime5 oxlint-plugin-decision.test.cloudflare.yes-line
 */
const YES_LINE = `log.js:1:1: [any-call] cloudflare/${MODEL} answered yes (0.95 >= 0.80): Does this call write personal data to a log? [Error/decision(any-call)]`;

/**
 * Requests the mock sees when the first is rate limited and the retry succeeds.
 * @hime5 oxlint-plugin-decision.test.cloudflare.retried
 */
const RETRIED = 2;

/**
 * Source with two separate logging calls, each a match of its own.
 * @hime5 oxlint-plugin-decision.test.cloudflare.two-calls
 */
const TWO_CALLS = "console.log(user.email);\nconsole.log(user.phone);\n";

/**
 * Count expected when each of two matches or rules is asked separately.
 * @hime5 oxlint-plugin-decision.test.cloudflare.both
 */
const BOTH = 2;

/** Provides the mock Cloudflare API for the lifetime of one case. */
const withCloudflare = <Value>(
  effect: Effect.Effect<Value, TestError, MockCloudflare | Services>,
): Effect.Effect<Value, TestError, Services> =>
  MockCloudflareLayer.pipe(
    Layer.build,
    Effect.flatMap((context) => Effect.provideContext(effect, context)),
    Effect.scoped,
  );

/**
 * Lints the logging source with the Cloudflare model, where the token selects the mock's answer.
 */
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

/**
 * Checks that a yes answer fails the lint with the decision finding.
 * @hime5 oxlint-plugin-decision.test.cloudflare.reports-yes
 */
const reportsYes = Effect.gen(function* test() {
  const run = yield* lintWith("yes");
  strictEqual(run.status, FAILED, outputOf(run));
  deepStrictEqual(decisionLines(run), [YES_LINE]);
});

/** Picks the parts of a logged request that show where it went and what it asked. */
const summaryOf = ({ url, authorization, gateway, body }: LoggedRun): object => ({
  url,
  authorization,
  gateway,
  model: body.model,
  types: pipe(
    Rec.values(body.questions),
    Arr.map(({ type }) => type),
  ),
});

/**
 * Checks that the request goes to the Workers AI run endpoint through the default gateway with the
 * token.
 * @hime5 oxlint-plugin-decision.test.cloudflare.sends-gateway-request
 */
const sendsTheGatewayRequest = Effect.gen(function* test() {
  yield* lintWith("yes");
  const runs = yield* loggedRuns;
  deepStrictEqual(
    pipe(Arr.head(runs), Option.map(summaryOf)),
    Option.some({
      url: `/client/v4/accounts/account-id/ai/run/${MODEL}`,
      authorization: "Bearer yes",
      gateway: "default",
      model: "clef-flash",
      types: ["noul"],
    }),
  );
});

/**
 * Checks that the configured gateway and metadata naming the repository and CI context are sent.
 * @hime5 oxlint-plugin-decision.test.cloudflare.names-caller
 */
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

/**
 * Checks that a no answer passes without findings.
 * @hime5 oxlint-plugin-decision.test.cloudflare.passes-on-no
 */
const passesOnNo = Effect.gen(function* test() {
  const run = yield* lintWith("no");
  strictEqual(run.status, PASSED, outputOf(run));
  deepStrictEqual(decisionLines(run), []);
});

/**
 * Checks that an authentication failure passes and prints the Cloudflare error.
 * @hime5 oxlint-plugin-decision.test.cloudflare.warns-on-denied
 */
const warnsOnDenied = Effect.gen(function* test() {
  const run = yield* lintWith("denied");
  strictEqual(run.status, PASSED, outputOf(run));
  assertInclude(run.stderr, "http 401: Authentication error");
});

/**
 * Checks that a rate limited request is retried and its answer still reported.
 * @hime5 oxlint-plugin-decision.test.cloudflare.retries-rate-limits
 */
const retriesRateLimits = Effect.gen(function* test() {
  const run = yield* lintWith("busy");
  strictEqual(run.status, FAILED, outputOf(run));
  deepStrictEqual(decisionLines(run), [YES_LINE]);
  const runs = yield* loggedRuns;
  strictEqual(runs.length, RETRIED);
});

/**
 * Requests made before the spend limit stops further asking.
 * @hime5 oxlint-plugin-decision.test.cloudflare.one-request
 */
const ONE_REQUEST = 1;

/**
 * Checks that hitting the spend limit stops further requests without failing CI.
 * @hime5 oxlint-plugin-decision.test.cloudflare.stops-at-spend-limit
 */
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

/**
 * Checks that two matches in one file are asked in separate requests.
 * @hime5 oxlint-plugin-decision.test.cloudflare.asks-each-match
 */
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

/**
 * Second decision rule added to a cached project to check only it is asked anew.
 * @hime5 oxlint-plugin-decision.test.cloudflare.other-rule
 */
const otherRule = {
  ...callRule,
  id: "phone-call",
  question: "Does this call write a phone number to a log?",
};

/** Collects the instructions of every question the mock was asked. */
const questionsOf = (runs: readonly LoggedRun[]): readonly string[] =>
  pipe(
    runs,
    Arr.flatMap(({ body }) => Rec.values(body.questions)),
    Arr.map(({ instructions }) => instructions),
  );

/**
 * Model setting naming the Workers AI provider, as the config file writes it.
 * @hime5 oxlint-plugin-decision.test.cloudflare.cloudflare-model
 */
const CLOUDFLARE_MODEL = `cloudflare/${MODEL}`;

/** Rewrites the project's oxlint config with a new set of decision rules. */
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

/**
 * Checks that after adding a rule only it is asked, while cached answers serve the first.
 * @hime5 oxlint-plugin-decision.test.cloudflare.asks-only-added-rule
 */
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
