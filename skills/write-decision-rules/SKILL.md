---
name: write-decision-rules
description: >
  Use when writing, wiring up, or debugging lint rules for @r_masseater/oxlint-plugin-decision: rules
  phrased as plain-English questions that decision models on Workers AI or the Typesafe API answer about functions, calls,
  JSX elements, or whole files in an Oxlint run. Covers defineDecisionRule, createDecisionPlugin,
  enabling the rules in oxlint.config.ts, select, answer kinds, context, per-rule models, settings,
  explain mode, and keeping request cost under control. Also use when someone wants a lint check
  that a pattern-based linter cannot express.
---

# write-decision-rules

This skill exists to teach an agent to author decision rules with @r_masseater/oxlint-plugin-decision, load them into Oxlint, tune their questions and cutoffs, and avoid the mistakes that silently report nothing or send far more paid requests than intended.

The package ships no rules. You write each rule as a yes/no (or pick-one) question with `defineDecisionRule`. You bundle the rules with `createDecisionPlugin` in a plugin file of your own. Then you load that file through `jsPlugins` in `oxlint.config.ts` and turn each rule on by name. Decision models return probabilities, never text. So a rule cannot produce an explanation or a fix.

## Setup

1. Install the plugin next to Oxlint (`oxlint` >= 1.87.0 is a peer dependency).

   ```sh
   npm i -D oxlint @r_masseater/oxlint-plugin-decision
   export CLOUDFLARE_ACCOUNT_ID="..."
   export CLOUDFLARE_API_TOKEN="..."   # account API token with Workers AI Read
   ```

   Result: `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` are set in the shell that runs oxlint. The default model, `cloudflare/@cf/cloudflare/clef-flash`, runs on Workers AI. `typesafe/jev-...` models read `TYPESAFE_API_KEY` instead. Without it the plugin warns once and reports nothing. When `CI` is set, the plugin asks no model at all unless the `ci` setting opts in.

2. Write a plugin file that default-exports `createDecisionPlugin`.

   ```js
   // decision-plugin.mjs
   import { createDecisionPlugin, defineDecisionRule } from "@r_masseater/oxlint-plugin-decision";

   export default createDecisionPlugin({
     name: "team",
     rules: [
       defineDecisionRule({
         id: "no-pii-in-logs",
         target: "call",
         question:
           "Does this call write personal data, such as an email or phone number, to a log or console?",
         cutoff: 0.8,
       }),
     ],
   });
   ```

3. Load the file and turn each rule on as `<plugin name>/<rule id>`.

   ```ts
   // oxlint.config.ts
   import { defineConfig } from "oxlint";

   export default defineConfig({
     jsPlugins: ["./decision-plugin.mjs"],
     rules: {
       "team/no-pii-in-logs": "error",
     },
   });
   ```

   Result: `npx oxlint` lints with the rule. A rule that is defined but not listed under `rules` never sends a request. The plugin name defaults to `decision` when `name` is omitted.

`createDecisionPlugin` validates every rule and setting when the plugin loads and throws on a bad value. A typo fails the oxlint run instead of being ignored.

## Core Patterns

### Pick the target and phrase the question

| `target`     | The model reads                                          | The error underlines |
| ------------ | -------------------------------------------------------- | -------------------- |
| `"function"` | The whole function; arrows and methods include the name. | The signature line   |
| `"call"`     | The whole call expression.                               | The whole call       |
| `"jsx"`      | The whole element, children included.                    | The opening tag      |
| `"file"`     | The whole file.                                          | The first line       |

There is no other target and no selector syntax. With the default `boolean` answer, "yes" means "report this". Phrase the question so that yes is the violation. The wording is the rule. "Does this send personal data" also fires on a legitimate `mailer.send(user.email, ...)`. Adding "to a log or console" stops that. Questions and messages are English sentences. `message` replaces the question in the diagnostic with a short sentence.

Every rule has an `id`, a `target`, a `question` and a `cutoff`. The `id` is lowercase words joined by hyphens, unique in the plugin. The `cutoff` is from 0.8 to 1, inclusive. The optional fields are `message`, `select`, `answer`, `context` and `model`. File rules can also set `location`.

### Narrow matches with `select` before any request

`select(node, { name, context })` gets the ESTree node oxlint parsed and returns `true` to ask about it. Rejected matches cost nothing. `name` is the function's own or binding name, the callee as written (`console.error`, `it.only`) or the JSX tag name. It is `undefined` for file rules and for anonymous matches.

```js
defineDecisionRule({
  id: "test-proves-its-name",
  target: "call",
  select: (node) =>
    node.type === "CallExpression" &&
    node.callee.type === "Identifier" &&
    ["it", "test"].includes(node.callee.name),
  question: "Would this test still pass if the behaviour its name claims were broken?",
  cutoff: 0.8,
});
```

Use `select` for structure the AST already answers; leave judgement to the question.

### Choose the answer kind

```js
// classify: report when the picked label is in `report` and its probability clears cutoff
defineDecisionRule({
  id: "stale-comment",
  target: "function",
  question: "How does the comment right above this function relate to what the function does?",
  cutoff: 0.8,
  context: { scope: "comment" },
  answer: {
    kind: "classify",
    labels: {
      accurate: "The comment describes what the code does",
      stale: "The comment describes behavior the code no longer has",
      redundant: "The comment repeats the code without adding anything",
    },
    report: ["stale"],
  },
});

// severity: report when the rating is at least `minimum` (default "warn") and clears cutoff
defineDecisionRule({
  id: "security-smell",
  target: "function",
  question: "Does this function handle untrusted input in a way that could be exploited?",
  cutoff: 0.8,
  answer: { kind: "severity", minimum: "warn" },
});
```

The kinds are `boolean` (default), `classify`, and `severity`. You never write a schema.

### Send surrounding source with `context`

| `context`                                  | Sent with the match                                    |
| ------------------------------------------ | ------------------------------------------------------ |
| `{ scope: "node" }` (default)              | Nothing.                                               |
| `{ scope: "lines", before: 5, after: 5 }`  | Numbered lines around the match; both default to 5.    |
| `{ scope: "enclosing", kind: "function" }` | The nearest enclosing `function`, `class`, or `block`. |
| `{ scope: "file" }`                        | The whole file.                                        |
| `{ scope: "comment" }`                     | The match starting at the comments directly above it.  |

With `{ scope: "comment" }`, a match needs a comment directly above it. The comment may also sit above the `export` or declaration holding the match. Without one, the match is not asked about at all. Wider context costs more tokens, and an edit anywhere in the context re-asks that file.

### Point a file rule at a line

A `"file"` rule can add `location: { question, cutoff }`. It moves the diagnostic from the first line to the suspected violation. The location `cutoff` must be from 0.8 to 1. An uncertain location keeps the first-line diagnostic. So does a file cut by `maxSnippetChars`.

### Set models and plugin settings

Settings apply to the whole plugin. Pass them to `createDecisionPlugin` or put them under `settings.<plugin name>` in `oxlint.config.ts`. The config file wins.

| Setting           | Default                                  | Meaning                                                                                                                                                                                                    |
| ----------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `model`           | `"cloudflare/@cf/cloudflare/clef-flash"` | A decision model id (Clef or Jev), or a list; every listed model answers every match.                                                                                                                      |
| `ci`              | `"off"`                                  | When `CI` is set: `"off"` asks no model and reports nothing. `"fail"` and `"skip"` run the rules in CI; when a model can't be asked, `"fail"` fails the run and `"skip"` warns. A spent budget only warns. |
| `timeoutMs`       | `10000`                                  | Per-file budget shared by every request, retry, and location refinement.                                                                                                                                   |
| `maxSnippetChars` | `4000`                                   | Longer snippets are cut and end with `/* ...truncated */`.                                                                                                                                                 |
| `explain`         | `false`                                  | `true`/`"text"` or `"json"` prints why each match was or wasn't reported, to stderr.                                                                                                                       |

A rule's model comes from the first source that sets one. The rule's options in `oxlint.config.ts` come first, such as `["warn", { model: "typesafe/jev-latest" }]`. Next comes the rule's own `model`, and then `settings.<plugin name>.model`. After that comes the `model` passed to `createDecisionPlugin`. The default comes last.

When tuning a question or cutoff, or switching models, read [tuning rules](references/tuning.md) first.

The plugin asks only Clef and Jev. Other models and custom providers are refused.

## Common Mistakes

### HIGH: the API key is put in code or config

```js
// Wrong: there is no apiKey setting; createDecisionPlugin rejects unknown keys
createDecisionPlugin({ name: "team", apiKey: process.env.KEY, rules });

// Right: export CLOUDFLARE_API_TOKEN, which the provider reads
createDecisionPlugin({ name: "team", rules });
```

Keys are read only from environment variables.
See `options.ts` and `runtime.ts` in `src/decision/`.

### HIGH: a broad target on a whole codebase

Every match is a paid request unless cached. The plugin has no per-file cap, budget, include/exclude or changed-files option. A `"call"` rule without `select` asks about every call in every linted file. Narrow with `select`, and scope files and rules with oxlint `overrides`. Lint only changed files by passing their paths to oxlint. A list of models multiplies the requests.

### HIGH: decision rules on in the editor config

The oxlint editor extension lints on every keystroke. Each edit inside a match is a request that blocks the language server. Keep decision rules off in the config the editor reads. Enable them in an overlay used for pre-push, as below. In CI the rules ask nothing unless `ci` is `"fail"` or `"skip"`.

```ts
// oxlint.ci.config.ts
import { defineConfig } from "oxlint";

import base from "./oxlint.config.ts";

export default defineConfig({
  extends: [base],
  rules: { "team/no-pii-in-logs": "error" },
});
```

Run it with `oxlint -c oxlint.ci.config.ts`; outside CI, or with `ci` opted in, it asks the models. Keep `jsPlugins` in the base config so the overlay inherits it.

### MEDIUM: a question where "yes" means "fine"

Asking whether a function is named well reports the well-named functions. With the `boolean` answer, ask about the violation. Or use `classify` with `report` listing only the bad labels.

### MEDIUM: rule ids that are not lowercase-hyphenated or are repeated

`id` must match `^[a-z0-9]+(?:-[a-z0-9]+)*$` and be unique within the plugin. `rules` must list at least one rule. Otherwise loading the plugin throws (`src/decision/options.ts`).

## Completion

1. Run `npx oxlint` (or the CI overlay) on a file that should fail and one that should pass. Result: the failing file gets a diagnostic like `[no-pii-in-logs] cloudflare/... answered yes (0.93 >= 0.80): ...`. The passing file gets none.
2. If nothing is reported, run once with `OXLINT_DECISION_EXPLAIN=1` and check stderr. A missing match means the target, `select` or `context: { scope: "comment" }` excluded it. An `error` line means the key, timeout or API failed. A low probability means the question or cutoff needs tuning (see [tuning rules](references/tuning.md)).
3. If the plugin fails to load, fix the rule or setting the thrown error names; do not remove validation.

This skill describes [`src`](../../src), [`README.md`](../../README.md), [`src/skill-write-decision-rules.task.md`](../../src/skill-write-decision-rules.task.md) and [`src/skill-write-decision-rules.test.ts`](../../src/skill-write-decision-rules.test.ts).
