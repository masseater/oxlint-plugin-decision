---
name: write-decision-rules
description: Use when adding a lint rule to Oxlint that a pattern cannot express, such as "no personal data in logs" or "a function's name must match what it does", by writing the rule as a plain-English question with @r_masseater/oxlint-plugin-decision. Covers the plugin file, the oxlint.config.ts entries, choosing what code each rule asks about (functions, calls, JSX elements or whole files), the surrounding source the model sees, yes/no, label and severity answers, credentials, settings, per-rule models, and making the rules run in CI. For a rule that already runs but reports the wrong code or nothing, use tune-decision-rules; for checking Markdown or other text outside Oxlint, use judge-text-with-decision-rules.
---

# write-decision-rules

The package ships no rules. You write each rule as a question in a plugin file of your own, register that file in `oxlint.config.ts`, and turn each rule on by name. Every match the rule selects is sent to a decision model with the question, and the rule reports when the answer it cares about reaches the cutoff, which is 0.9 unless the rule moves it with `cutoffOffset`.

## Setup

1. Install Oxlint and the plugin. The plugin needs Node.js 26.13.1 or later and the peer dependencies `effect`, `@effect/platform-node-shared` and `@effect/sql-sqlite-node` (^4.1.0).

   ```sh
   vp add -D oxlint @r_masseater/oxlint-plugin-decision
   ```

2. Give the process the credentials of the model. The default model reads `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (an account API token with Workers AI Read) and goes through the AI Gateway named `default`, or the one in `CLOUDFLARE_AI_GATEWAY_ID`. Other model ids and the variables they read are in the table of [the README](../../README.md). Keep credentials in the environment: the plugin options have no field for them.

3. Write the plugin file. `createDecisionPlugin` takes the plugin `name` (default `decision`), the `rules`, and the shared options.

   ```js
   // decision-plugin.mjs
   import { createDecisionPlugin, defineDecisionRule } from "@r_masseater/oxlint-plugin-decision";

   export default createDecisionPlugin({
     name: "team",
     ci: "fail",
     rules: [
       defineDecisionRule({
         id: "no-pii-in-logs",
         target: "call",
         question:
           "Does this call write personal data, such as an email or phone number, to a log or console?",
       }),
     ],
   });
   ```

4. Load the file and turn each rule on as `<plugin name>/<rule id>`. Keep the plugin file and the config out of the linted files, or their own text is sent to the model as a file to judge.

   ```ts
   // oxlint.config.ts
   import { defineConfig } from "oxlint";

   export default defineConfig({
     jsPlugins: ["./decision-plugin.mjs"],
     ignorePatterns: ["decision-plugin.mjs", "oxlint.config.ts"],
     rules: {
       "team/no-pii-in-logs": "error",
     },
   });
   ```

Result: `vp exec oxlint -c oxlint.config.ts` on a file that logs `user.email` prints a diagnostic coded `team(no-pii-in-logs)` whose message reads `[no-pii-in-logs] <provider>/<model> answered yes (<score> >= 0.90): <question>`. If it prints nothing, read the warnings on stderr and go to Common Mistakes.

## Core Patterns

### Choose the target

`target` decides which nodes become matches. Each match is one question to the model. Jev gets the questions of a file in one request of at most 64 questions, and the other models get one request for each snippet with every question about it.

| `target`   | Nodes asked about                                                 | Reported at                        |
| ---------- | ----------------------------------------------------------------- | ---------------------------------- |
| `function` | function declarations, function expressions, arrow functions      | the first line of the function     |
| `call`     | call expressions (`f()`, `a.b()`); `new X()` is not a call target | the whole call                     |
| `jsx`      | JSX elements                                                      | the opening tag                    |
| `file`     | the whole file                                                    | line 1, or a line `location` picks |

For a function stored in a variable, a property or a class member, the snippet includes the name that holds it, so a question about the function's name works for `const getUser = async () => {}` too ([nodes.ts](../../src/decision/nodes.ts)).

### Write the question so that "yes" is the violation

With the default answer, the rule reports when the model's probability of **yes** is at least the cutoff, which is 0.9. Ask about the problem, not about compliance: "Does this call write personal data to a log?" reports leaks, while "Is this call safe?" reports the safe calls. `cutoffOffset` moves the cutoff from 0.9 by a signed amount between -0.4 and 0.1, and a rule that needs no move leaves it out. `message` replaces the question in the diagnostic text when the question is long.

### Ask only about the code that matters with `select`

`select(node, { name, context })` runs before anything is sent; return `false` to skip the node. `name` is the source text of the function's name, the callee of a call, or the tag of a JSX element. Skipped nodes cost nothing.

```js
defineDecisionRule({
  id: "fetcher-is-read-only",
  target: "function",
  question:
    "Does this function's name describe only reading or fetching data, while its body also writes, logs or sends something?",
  select: (_node, { name = "" }) => /^(?:get|find|load|fetch)/u.test(name),
});

defineDecisionRule({
  id: "no-pii-in-console",
  target: "call",
  question: "Does this call write personal data, such as an email or phone number, to the console?",
  select: (node) =>
    node.callee.type === "MemberExpression" &&
    node.callee.object.type === "Identifier" &&
    node.callee.object.name === "console",
});
```

`select` must be a function; anything else stops the run with an error naming `select`.

### Show the model the source around the match with `context`

By default the model sees only the match. `context` adds surrounding source, which the request marks as background for understanding the snippet ([context.ts](../../src/decision/context.ts)):

- `{ scope: "lines", before, after }`: numbered lines around the match, 5 before and 5 after by default.
- `{ scope: "enclosing", kind: "function" | "class" | "block" }`: the nearest enclosing function, class or block; the whole file when there is none.
- `{ scope: "file" }`: the whole file.
- `{ scope: "comment" }`: sends the comments directly above the match together with the match, and **skips every match that has no such comment**. Use it for rules that compare a comment with the code it describes.

### Answer with labels or a severity instead of yes/no

`answer` changes the question into a choice; the cutoff then applies to the probability of the chosen label.

```js
defineDecisionRule({
  id: "log-content",
  target: "call",
  question: "What does this call write to the log?",
  answer: {
    kind: "classify",
    labels: { safe: "Nothing personal", leaks: "Personal data such as an email or phone number" },
    report: ["leaks"],
  },
});

defineDecisionRule({
  id: "risky-error-handling",
  target: "function",
  question: "Does this function swallow errors that its callers need to see?",
  answer: { kind: "severity", minimum: "error" },
});
```

`classify` needs at least two labels, and every label in `report` must be one of them. `severity` asks for `none`, `info`, `warn` or `error` and reports at `minimum` or above; `minimum` defaults to `warn`.

### Point a file rule at a line with `location`

A `file` rule reports at line 1 unless it has `location: { question, cutoffOffset }`. The model is then asked which numbered line holds the violation, and the report moves there when the line's probability reaches the location cutoff, which is 0.9 moved by `cutoffOffset`. An uncertain answer keeps the report at line 1. `location` is refused on other targets, and a file longer than `maxSnippetChars` (default 4000) is cut and reported at line 1 without the location question.

```js
defineDecisionRule({
  id: "no-secrets-in-fixtures",
  target: "file",
  question: "Does this file contain a real-looking API key, password or private key?",
  location: { question: "Select the line that holds the secret." },
});
```

### Set options in code and override them per project

The options of `createDecisionPlugin` are `ci`, `timeoutMs` (default 10000, for all requests of one file), `maxSnippetChars` (default 4000), `model` and `explain`. The same keys under `settings.<plugin name>` in `oxlint.config.ts` override the code. One rule's model can be changed in its rule options, which accept only `model`:

```ts
export default defineConfig({
  jsPlugins: ["./decision-plugin.mjs"],
  settings: { team: { ci: "fail", timeoutMs: 20000 } },
  rules: {
    "team/no-pii-in-logs": "error",
    "team/log-content": ["error", { model: "<another model id from the README>" }],
  },
});
```

A rule's own `model` field overrides the plugin's, and an array of models asks each model and reports each yes as its own diagnostic. Leave `model` unset to use the default; the README lists every accepted id.

### Make the rules run in CI

When the `CI` variable is set to anything but `0`, `false`, `off` or `no`, the default `ci: "off"` asks no model, warns `CI is set, so no decision model is asked`, and lets the run pass. Choose:

- `ci: "fail"`: ask in CI, and fail the run when credentials are missing or a question gets no answer. The questions without an answer are a diagnostic of their own with the reason, next to the findings of the other questions. A provider answer that says the credit or budget is spent (HTTP 402, 403 or 429) only warns.
- `ci: "skip"`: ask in CI, but only warn about missing credentials and failed requests, as outside CI.

Outside CI the three values behave the same: missing credentials and failed requests warn and the run passes ([runtime.ts](../../src/decision/runtime.ts), [report.ts](../../src/judge-code/report.ts)).

### Run a rule only where an environment variable is set

`env` lists the environment variables a rule needs. The rule asks nothing and reports nothing while any listed variable is unset or empty, and the other rules of the plugin keep running. Use it for a rule that only some machines or jobs should run, such as one that is switched on with `RUN_DECISION_LINT=1` or that needs a credential the rest do not.

```js
defineDecisionRule({
  id: "no-pii-in-logs",
  target: "call",
  question: "Does this call write personal data to a log?",
  env: ["RUN_DECISION_LINT"],
});
```

Set `OXLINT_PLUGIN_DECISION=off` to switch every rule of the plugin off at once: no decision model is asked, the plugin warns `OXLINT_PLUGIN_DECISION is off, so no decision model is asked`, and the run passes. `judgeText` returns `unknown` with the same reason ([runtime.ts](../../src/decision/runtime.ts)).

## Common Mistakes

### HIGH: The rules never run in CI

```js
createDecisionPlugin({ name: "team", rules });
```

Under `CI` this asks nothing and passes every file. Set `ci: "fail"` in the plugin or in `settings.team`, and give the CI job the credentials.

### HIGH: The rule is defined but not turned on

A rule listed in `rules` of the plugin but missing from `rules` of `oxlint.config.ts` sends no request and reports nothing. Add `"<plugin name>/<rule id>": "error"` for every rule ([config.boundary.test.ts](../../src/config.boundary.test.ts)).

### HIGH: The question asks whether the code is fine

"Is this function's name accurate?" answers yes for good code, so the rule reports the good code. Ask whether the problem is present.

### HIGH: Settings under the wrong key

`settings` are read under the plugin's `name`. With `name: "team"`, `settings: { decision: { ci: "fail" } }` is ignored ([plugin.ts](../../src/plugin.ts)).

### A key written into the plugin file

```js
createDecisionPlugin({ name: "team", apiKey: "sk-...", rules });
```

The options reject unknown fields (`Expected no excess property`), and a key in a committed file leaks. Credentials come only from the environment.

### MEDIUM: Values the plugin refuses

The run stops with `oxlint-plugin-decision: ...` when a `cutoffOffset` is below -0.4 or above 0.1, an `id` is not lowercase words joined by hyphens or is used twice, `location` is set on a non-file rule, `context.scope` is unknown, a classify `report` names a label not in `labels`, or a model id is not one of the decision models in the README (`model must be a decision model`) ([options.ts](../../src/decision/options.ts)).

### MEDIUM: Missing credentials look like a clean run

Without the variables, the plugin warns `<VARIABLE> is not set, skipping <provider> models` on stderr and reports nothing, and the exit code is 0. Check stderr after the first run.

## Completion

1. Run `vp exec oxlint -c oxlint.config.ts <a file that breaks the rule> <a file that follows it>` with the credentials set. The first file gets a `<plugin name>(<rule id>)` diagnostic and the second gets none.
2. Run the same command with `CI=1`. With `ci: "fail"` or `"skip"` the diagnostic still appears; stderr does not say `CI is set, so no decision model is asked`.
3. Answers are cached in the SQLite database `node_modules/.cache/oxlint-plugin-decision/answers.db` under the directory Oxlint runs in, or under the workspace folder in an editor. A second run sends no request for unchanged code, question, context and model.

When a rule reports the wrong code or nothing, read <skill:@r_masseater/oxlint-plugin-decision#tune-decision-rules>.

## 出典

- [README](../../README.md)
- [types.ts](../../src/decision/types.ts)
- [schema.ts](../../src/decision/schema.ts)
- [answer.ts](../../src/decision/answer.ts)
- [visitor.ts](../../src/judge-code/visitor.ts)
- [wire.ts](../../src/decision/wire.ts)
- [override.ts](../../src/judge-code/override.ts)
- [example.test.fixture.ts](../../src/example.test.fixture.ts)
