---
name: write-decision-rules
description: Use when adding a lint rule to Oxlint that a pattern cannot express, such as "no personal data in logs" or "a function's name must match what it does", by writing the rule as a plain-English question with @r_masseater/oxlint-plugin-decision. Covers the plugin file, the oxlint.config.ts entries, choosing what code each rule asks about (top-level statements, functions, calls, JSX elements or, with an extra option, whole files), the surrounding source the model sees, credentials, settings, per-rule models, and making the rules run in CI. For a rule that already runs but reports the wrong code or nothing, use tune-decision-rules.
---

# write-decision-rules

The package ships no rules. You write each rule as a question in a plugin file of your own, register that file in `oxlint.config.ts`, and turn each rule on by name. Every match the rule selects is sent to a decision model with the question, and the rule reports when the probability of yes reaches the cutoff, which is 0.9 unless the rule moves it with `cutoffOffset`.

## Setup

1. Install Oxlint and the plugin. Add the peers of the plugin explicitly when the package manager does not install them.

   ```sh
   vp add -D oxlint @r_masseater/oxlint-plugin-decision
   ```

2. Give the process the credentials of the model. The default model reads `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (an account API token with Workers AI Read). The other model ids and the variables they read are in [the README](../../README.md). Keep credentials in the environment: the plugin options have no field for them.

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

4. Load the file and turn each rule on as `<plugin name>/<rule id>`. Keep the plugin file and the config out of the linted files, or their own text is sent to the model to judge.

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

   With `vp lint` of Vite+, put the same object under `lint` in `vite.config.ts`, with `vite.config.ts` in place of `oxlint.config.ts` in `ignorePatterns`; `vp lint` does not read `oxlint.config.ts`.

   Oxlint lints `node_modules` unless a `.gitignore` names it, and each match there is a paid question. In a project without one, add `node_modules` to `ignorePatterns`.

Result: `vp exec oxlint -c oxlint.config.ts` on a file that logs `user.email` prints a diagnostic coded `team(no-pii-in-logs)` whose message reads `[no-pii-in-logs] <provider>/<model> answered yes (<score> >= 0.90): <question>`. If it prints nothing, read the warnings on stderr and go to Common Mistakes.

## Core Patterns

### Choose the target

`target` decides which nodes become matches; without it, the rule asks about each top-level statement. Each match is sent in full. Each match is one question to the model, and questions about the same code with the same `context` share a request.

| `target`              | Nodes asked about                                                                                                                                                   | Reported at                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `statement` (default) | each statement at the top level of the file, such as a declaration with everything in it; imports, exports of a name declared elsewhere and directives are left out | the first line of the statement |
| `function`            | function declarations, function expressions, arrow functions                                                                                                        | the first line of the function  |
| `call`                | call expressions (`f()`, `a.b()`); `new X()` is not a call target                                                                                                   | the whole call                  |
| `jsx`                 | JSX elements                                                                                                                                                        | the opening tag                 |
| `file`                | the whole file, unless it holds no text; needs `letTheModelReadTheWholeFile: true`                                                                                  | line 1                          |

For a function stored in a variable, a property or a class member, the snippet includes the name that holds it, so a question about the function's name works for `const getUser = async () => {}` and `exports.getUser = async () => {}` too.

Pick the smallest target that holds the problem. A larger one costs more tokens, is asked again after every change inside it, and hides the problem from the model among other code. A rule that needs the whole file, as `target: "file"` or as `context: { scope: "file" }`, must also set `letTheModelReadTheWholeFile: true`, or the run stops.

Code that is longer than the model can read at once is never cut. It is reported with `split it into parts that the model can read`, in CI and outside it.

### Write the question so that "yes" is the violation

The rule reports when the model's probability of **yes** is at least the cutoff, which is 0.9. A question that covers several problems becomes one rule for each problem. Ask about the problem, not about compliance: "Does this call write personal data to a log?" reports leaks, while "Is this call safe?" reports the safe calls. `cutoffOffset` moves the cutoff from 0.9 by a signed amount between -0.4 and 0.1, and a rule that needs no move leaves it out. `message` replaces the question in the diagnostic text when the question is long.

### Ask only about the code that matters with `select`

`select(node, { name, context })` runs before anything is sent; return `false` to skip the node. `name` is the source text of the function's name, the callee of a call, the tag of a JSX element, or the name that a statement declares (the first one of `const a = 1, b = 2`). Skipped nodes cost nothing.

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

By default the model sees only the match. `context` adds surrounding source, which the request marks as background for understanding the snippet:

- `{ scope: "lines", before, after }`: the lines around the match, 5 before and 5 after by default.
- `{ scope: "enclosing", kind: "function" | "class" | "block" }`: the nearest enclosing function, with the name that holds it, class or block. When there is none, it is the top-level statement that holds the match, and nothing when that statement is only the match.
- `{ scope: "file" }`: the whole file; needs `letTheModelReadTheWholeFile: true`.
- `{ scope: "comment" }`: sends the comments directly above the match together with the match, and **skips every match that has no such comment**. For a call or a function it is also the comment above the declaration, class field, assignment, `await` or `return` that starts with it. For a class or a class member with decorators, it is also the comment between the decorators and the rest. A comment that ends a line of other code belongs to that code, one with an empty line below it belongs to no code, and neither is sent. A comment in braces between JSX children is not read. Use it for rules that compare a comment with the code it describes.

Nothing is around a whole file, so `target: "file"` takes no `context`.

### Point at a line inside the match with `location`

A rule reports at the start of the match unless it has `location: { question, cutoffOffset }`. When a match with text on more than one line breaks the rule, the model is asked again, for the numbered line that holds the violation, and the report moves there when the line's probability reaches the location cutoff, which is 0.9 moved by `cutoffOffset`. An uncertain answer keeps the report at the start of the match. Use it for targets that can be long, such as `statement` and `function`.

```js
defineDecisionRule({
  id: "no-secrets-in-fixtures",
  question: "Does this code contain a real-looking API key, password or private key?",
  location: { question: "Select the line that holds the secret." },
});
```

### Set options in code and override them per project

The options of `createDecisionPlugin` are `ci`, `timeoutMs` (default 10000, for all requests of one file), `model` and `explain`. The same keys under `settings.<plugin name>` in `oxlint.config.ts` override the code. One rule's model can be changed in its rule options, which accept only `model`:

```ts
export default defineConfig({
  jsPlugins: ["./decision-plugin.mjs"],
  settings: { team: { ci: "fail", timeoutMs: 20000 } },
  rules: {
    "team/no-pii-in-logs": "error",
    "team/fetcher-is-read-only": ["error", { model: "<another model id from the README>" }],
  },
});
```

A rule's own `model` field overrides the plugin's, and an array of models asks each model and reports each yes as its own diagnostic. Leave `model` unset to use the default; the README lists every accepted id.

### Make the rules run in CI

When the `CI` variable is set to anything but `0`, `false`, `off` or `no`, the default `ci: "off"` asks no model, warns `CI is set, so no decision model is asked`, and lets the run pass. Choose:

- `ci: "fail"`: ask in CI, and fail the run when credentials are missing or a question gets no answer. The questions without an answer are a diagnostic of their own with the reason, next to the findings of the other questions. The reason is on stderr too, because a disable comment or `--quiet` can hide the diagnostic. A provider answer that says the credit or budget is spent (HTTP 402, 403 or 429) only warns.
- `ci: "skip"`: ask in CI, but only warn about missing credentials and failed requests, as outside CI.

Outside CI the three values behave the same: missing credentials and failed requests warn and the run passes. The warning comes once for each model and reason and names the first file, such as `the decision model did not answer about some code, so it passes: typesafe/jev-latest: timeout (first in src/a.ts)`. Code that the model cannot read at once is reported with every value.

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

Set `OXLINT_PLUGIN_DECISION` to `off`, `no`, `false` or `0` to switch every rule of the plugin off at once: no decision model is asked, the plugin warns `OXLINT_PLUGIN_DECISION is off, so no decision model is asked`, and the run passes.

## Common Mistakes

### HIGH: The rules never run in CI

```js
createDecisionPlugin({ name: "team", rules });
```

Under `CI` this asks nothing and passes every file. Set `ci: "fail"` in the plugin or in `settings.team`, and give the CI job the credentials.

### HIGH: The rule is defined but not turned on

A rule listed in `rules` of the plugin but missing from `rules` of `oxlint.config.ts` sends no request and reports nothing. Add `"<plugin name>/<rule id>": "error"` for every rule.

### HIGH: The question asks whether the code is fine

"Is this function's name accurate?" answers yes for good code, so the rule reports the good code. Ask whether the problem is present.

### HIGH: Settings under the wrong key

`settings` are read under the plugin's `name`. With `name: "team"`, `settings: { decision: { ci: "fail" } }` is ignored.

### A key written into the plugin file

```js
createDecisionPlugin({ name: "team", apiKey: "sk-...", rules });
```

The options reject unknown fields (`Expected no excess property`), and a key in a committed file leaks. Credentials come only from the environment.

### MEDIUM: Values the plugin refuses

The run stops with `oxlint-plugin-decision: ...` when a `cutoffOffset` is below -0.4 or above 0.1, an `id` is not lowercase words joined by hyphens or is used twice, a rule shows the model the whole file without `letTheModelReadTheWholeFile: true`, a rule with `target: "file"` sets a `context`, `context.scope` is unknown, a rule has a field the plugin does not know, or a model id is not one of the decision models in the README (`model must be a decision model`).

### MEDIUM: Missing credentials look like a clean run

Without the variables, the plugin warns `<VARIABLE> is not set, skipping <provider> models` on stderr and reports nothing, and the exit code is 0. Check stderr after the first run.

## Completion

1. Run `vp exec oxlint -c oxlint.config.ts <a file that breaks the rule> <a file that follows it>` with the credentials set. The first file gets a `<plugin name>(<rule id>)` diagnostic and the second gets none.
2. Run the same command with `CI=1`. With `ci: "fail"` or `"skip"` the diagnostic still appears; stderr does not say `CI is set, so no decision model is asked`.
3. Answers are cached in the SQLite database `node_modules/.cache/oxlint-plugin-decision/answers.db` under the directory Oxlint runs in, or under the workspace folder in an editor. A second run sends no request for unchanged code, question, context and model.

When a rule reports the wrong code or nothing, read <skill:@r_masseater/oxlint-plugin-decision#tune-decision-rules>.
