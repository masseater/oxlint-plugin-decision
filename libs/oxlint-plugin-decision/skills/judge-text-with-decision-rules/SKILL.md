---
name: judge-text-with-decision-rules
description: Use when a script or CI step must check text that Oxlint does not lint, such as Markdown documents, notes, commit messages or generated prose, against a plain-English rule answered by a decision model with @r_masseater/oxlint-plugin-decision, and get back whether the text breaks the rule and on which line. Covers the judgeText call, its three results, credentials, CI behavior, caching and turning results into an exit code. For rules over JavaScript or TypeScript code run by Oxlint, use write-decision-rules.
---

# judge-text-with-decision-rules

`judgeText` asks one question about one text and returns `violation` with the line, `pass`, or `unknown` with the reason. It is synchronous and never throws for a failed request; it throws only for an input it does not accept, such as an unknown model id, an empty question or a `cutoffOffset` outside -0.4 to 0.1.

## Setup

Install the package (Node.js 26.13.1 or later, with the peer dependencies `effect`, `@effect/platform-node-shared` and `@effect/sql-sqlite-node` ^4.1.0) and set the credentials of the model in the environment. The Cloudflare models read `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`; the README table lists every model id and the variables it reads.

```sh
vp add -D @r_masseater/oxlint-plugin-decision
```

```js
// scripts/check-notes.mjs
import { readFileSync } from "node:fs";

import { judgeText } from "@r_masseater/oxlint-plugin-decision";

const file = "docs/notes.md";
const judged = judgeText({
  rule: {
    id: "notes-are-rules",
    question: "Does this note record finished work instead of standing rules?",
  },
  text: readFileSync(file, "utf8"),
  model: "cloudflare/@cf/cloudflare/clef-flash",
  timeoutMs: 60_000,
  ci: "fail",
});

if (judged.status === "violation") {
  console.error(`${file}:${judged.line}: breaks notes-are-rules`);
  process.exitCode = 1;
} else if (judged.status === "unknown") {
  console.error(`${file}: not judged: ${judged.reason}`);
  process.exitCode = 1;
}
```

Result: `node scripts/check-notes.mjs` exits 1 with `docs/notes.md:<line>: breaks notes-are-rules` for a note that breaks the rule, and 0 for one that follows it.

## Core Patterns

### Fill in every input

| Input       | Meaning                                                                                                                                                         |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rule`      | `id`, `question` (yes means the text breaks the rule), optional `cutoffOffset` that moves the cutoff of 0.9 for the probability of yes, and optional `location` |
| `text`      | the whole text, sent as it is with numbered lines                                                                                                               |
| `model`     | a full model id as `<provider>/<model>`, from the README table; there is no default                                                                             |
| `timeoutMs` | the time allowed for the question and the line questions together                                                                                               |
| `ci`        | `"off"` (default), `"fail"` or `"skip"`                                                                                                                         |

Ask about the problem: the result is `violation` only when the probability of yes reaches the cutoff (0.9 moved by `cutoffOffset`).

### Read the line

Every call also asks which line holds the violation. `line` is that line of `text`, counted from 1. When the model is not sure of the line (by default below 0.5), `line` is 1. Pass `rule.location: { question, cutoffOffset }` to say what the line contains and how sure the model must be ([judge-text.ts](../../src/judge-code/judge-text.ts)).

### Decide what `unknown` means

`unknown` comes with a `reason`:

- `CI is set, so no decision model is asked. ...`: `CI` is set and `ci` is `"off"` or missing. Pass `ci: "fail"` or `"skip"`; both ask in CI.
- `<VARIABLE>, <VARIABLE> is not set`: the credentials are missing.
- any other reason: the request failed, for example `timeout` or an HTTP error from the provider.

A check that enforces the rule treats `unknown` as a failure and prints the reason, as the setup does. A check that only advises may print it and pass.

### Judge many files

Call `judgeText` once per text. Answers are cached in the SQLite database `node_modules/.cache/oxlint-plugin-decision/answers.db` under the working directory, keyed by the model, the text and the question, so a rerun asks only about changed texts. Run the script from the same directory each time to reuse the cache.

```js
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { judgeText } from "@r_masseater/oxlint-plugin-decision";

const rule = {
  id: "notes-are-rules",
  question: "Does this note record finished work instead of standing rules?",
};
const files = readdirSync("docs")
  .filter((name) => name.endsWith(".md"))
  .map((name) => join("docs", name));

let failed = false;
for (const file of files) {
  const judged = judgeText({
    rule,
    text: readFileSync(file, "utf8"),
    model: "cloudflare/@cf/cloudflare/clef-flash",
    timeoutMs: 60_000,
    ci: "fail",
  });
  if (judged.status === "violation") {
    console.error(`${file}:${judged.line}: breaks ${rule.id}`);
    failed = true;
  } else if (judged.status === "unknown") {
    console.error(`${file}: not judged: ${judged.reason}`);
    failed = true;
  }
}
process.exitCode = failed ? 1 : 0;
```

## Common Mistakes

### HIGH: Treating every result but `violation` as a pass

```js
if (judgeText(input).status === "violation") process.exitCode = 1;
```

Without credentials, or in CI without `ci`, every text is `unknown` and the check passes without asking anything. Handle `unknown` explicitly ([judge-text.boundary.test.ts](../../src/judge-text.boundary.test.ts)).

### HIGH: Leaving `ci` out of a CI check

`ci` defaults to `"off"`, so under `CI` the call returns `unknown` at once and sends nothing. Pass `ci: "fail"` (or `"skip"`) in any script that runs in CI.

### MEDIUM: A bare or unknown model id

`model: "clef-flash"` or a chat model's id throws an `oxlint-plugin-decision: model "..."` error before anything is sent. Use a full id from the README table.

### MEDIUM: Awaiting a promise that is not there

`judgeText` returns the result directly. Reading `judged.status` works without `await`, and wrapping it in `Promise.all` gains no parallelism; the calls run one after another.

## Completion

1. Run the script on one text that breaks the rule and one that follows it, with the credentials set: the first prints its line and the run exits 1, the second exits 0.
2. Run it again with `CI=1`: the results are the same, and no reason says `CI is set`.
3. Run it without the credentials: it prints `not judged: ... is not set` and exits 1.

## 出典

- [README](../../README.md)
- [judge-text.ts](../../src/judge-text.ts)
- [runtime.ts](../../src/decision/runtime.ts)
- [database.ts](../../src/saved-answers/database.ts)
