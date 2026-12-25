---
name: tune-decision-rules
description: Use when an Oxlint rule written with @r_masseater/oxlint-plugin-decision reports code it should not, misses code it should catch, reports nothing at all, reports on the wrong line, or fails or times out, and the author needs to see what the decision model was asked and what it answered for every match before changing the question, cutoff, context or selection. Also use to print those answers as JSON for a CI log. For writing a new rule, use write-decision-rules.
---

# tune-decision-rules

Do not change a rule before you have seen what the model answered for the matches in question. The plugin prints, for every match it asks about, the questions sent, the probabilities returned, the verdict against the cutoff, whether the answer came from the cache, and any error.

## 前提

- <skill:@r_masseater/oxlint-plugin-decision#write-decision-rules>

## Setup

Turn on explain output for one run with the environment variable, which overrides every setting:

```sh
OXLINT_DECISION_EXPLAIN=1 vp exec oxlint -c oxlint.config.ts src/user.ts
```

`1`, `true`, `text` or any other value prints text; `json` prints one JSON object per line; `0`, `false`, `off` and `no` turn it off. To keep it on, set `explain` (`true`, `"text"` or `"json"`) in `createDecisionPlugin` or under `settings.<plugin name>` in `oxlint.config.ts`. `explain` is not a rule option: `["error", { explain: "json" }]` stops the run, because rule options accept only `model`.

```ts
// oxlint.config.ts
import { defineConfig } from "oxlint";

export default defineConfig({
  jsPlugins: ["./decision-plugin.mjs"],
  settings: { team: { explain: "json" } },
  rules: { "team/no-pii-in-logs": "error" },
});
```

The output goes to stderr, so `--format json` on stdout stays parseable. Result: one record per match and rule, including the matches that were not reported.

## Core Patterns

### Read a record

Text records look like this ([explain-text.ts](../../src/judge-code/explain-text.ts)):

```text
oxlint-plugin-decision explain: src/user.ts:5:3 [no-pii-in-logs] typesafe/jev-latest (served typesafe/jev-1.16.0) cached=no 812ms
  state: 46 chars "console.log(\"loaded\", user.email, user.phone)"
  s0: yes=0.95
    Consider only snippet "s0" in state.snippets. Does this call write personal data, such as an email or phone number, to a log or console?
  verdict: yes 0.95, cutoff 0.90, reported
```

- The first line gives the place, the rule id, the model asked and the model that served it, whether every answer of the record came from the cache, and the time the questions of the whole file took.
- `state` is the length and the start of the snippet sent. A snippet longer than `maxSnippetChars` (default 4000) ends in `/* ...truncated */`.
- Each question line gives the probabilities returned; `s0_location` is the line question of a file rule with `location`, which is asked only when the file breaks the rule.
- `verdict` is the probability of yes compared with the cutoff, then `reported` or `not reported`; `error: <reason>` replaces it when the question got no answer.

JSON records carry the same data as `file`, `line`, `column`, `rule`, `model`, `cutoff`, `durationMs`, `state`, `questions` (`id`, `question`, `probabilities`) and `reported`. A question that was answered adds `served`, `cached` and `yes`, the probability compared with the cutoff; one that was not adds `error`.

### No record at all: nothing was asked

Find the cause in this order:

1. The rule is not turned on as `"<plugin name>/<rule id>"` in `oxlint.config.ts`.
2. stderr says `<VARIABLE> is not set, skipping <provider> models`: the credentials are missing.
3. stderr says `CI is set, so no decision model is asked`: `CI` is set and `ci` is `"off"` (the default). Set `ci: "fail"` or `"skip"`.
4. No node matched: `select` returned `false`, `context: { scope: "comment" }` skips matches without a comment above them, or the code is not of the target's node types (`new X()` is not a `call`).

### A record with `error`

The question got no answer and nothing was reported for that match; the other matches of the file keep their answers.

- `timeout`: the answer did not come within `timeoutMs` (default 10000, shared by all rules of one file). Raise `timeoutMs`.
- `http 401: ...` and similar reasons come from the provider; check the credentials.
- `<model> refused to answer` or `<model> gave no valid answer`: the model answered the request but not this question.

When the provider refuses the key, says the credit or budget is spent, or asks for a longer wait than the file has, the plugin sends it nothing for up to a minute, and the questions of the files in between fail for the same reason ([ask-provider.ts](../../src/serve-decisions/ask-provider.ts)). When two files in a row get no answer within `timeoutMs`, the plugin sends that provider nothing for ten minutes, and the questions of the files in between fail for the same reason ([stalls.ts](../../src/settle-asks/stalls.ts)).

Outside CI and with `ci: "skip"`, a failure only warns; with `ci: "fail"` in CI it fails the run, except when the provider says the credit or budget is spent ([report.ts](../../src/judge-code/report.ts)). The warning names the first file only; the last lines of the run count the files for each reason, such as `oxlint-plugin-decision: 13 files have questions without an answer: timeout`.

### A false positive: reported with a high probability

Change one thing at a time and rerun on the same files:

- Make the question name the exact problem and exclude the case it caught, for example "personal data, such as an email or phone number" instead of "sensitive data".
- Give the rule a positive `cutoffOffset` (up to 0.1) when the wrong reports sit just above the cutoff of 0.9.
- Narrow `select` so the match is never asked about.
- Add `context` when the model lacked a definition it needed, such as `{ scope: "enclosing", kind: "function" }`.

### A false negative: not reported

`cutoffOffset` cannot move the cutoff below 0.5, and the unstable range sits under 0.9, so a probability under 0.9 is fixed by the question, not the cutoff:

- Add `context` so the model sees what the snippet refers to.
- Split a broad question into narrower rules, one for each case.
- If `state` shows a truncated snippet, raise `maxSnippetChars`.

### A file rule reports on line 1

A file rule reports at line 1 when it has no `location`, when the snippet was truncated, or when the `s0_location` answer for the line stayed below the location cutoff. Make the location question name what the line contains, or raise `maxSnippetChars` for long files.

### Cached answers

`cached=yes` means the answers were read from the SQLite database `node_modules/.cache/oxlint-plugin-decision/answers.db` under the directory Oxlint runs in, or under the workspace folder in an editor. Changing the question, the context, the snippet or the model asks again; the same inputs never do, also after the code moved to another line or file. Delete that file to ask every match again after a change on the provider's side.

`the answers are not saved in <file>: <reason>` on stderr means that the database cannot be used, for example because its folder is read-only. The rules still run, and the next run asks their questions again.

## Common Mistakes

### HIGH: Tuning from the diagnostics alone

Oxlint's own output shows only reported matches. Lowering or raising the cutoff without the probabilities of the matches that were not reported is guesswork. Turn on explain output first.

### HIGH: `explain` in the rule options

```ts
import { defineConfig } from "oxlint";

export default defineConfig({
  jsPlugins: ["./decision-plugin.mjs"],
  rules: { "team/no-pii-in-logs": ["error", { explain: "json" }] },
});
```

Rule options accept only `model`, so Oxlint stops before linting with `Unexpected property "explain". Expected properties: "model".` Put `explain` under `settings.<plugin name>` or use `OXLINT_DECISION_EXPLAIN` ([override.ts](../../src/judge-code/override.ts)).

### MEDIUM: Expecting JSON from `explain: true`

`true` prints text. Use `"json"` when a script or a CI step reads the records.

### MEDIUM: A setting that keeps explain output off

`OXLINT_DECISION_EXPLAIN` wins over the `explain` option in both directions: `OXLINT_DECISION_EXPLAIN=0` silences a config that sets `explain: "json"` ([explain.ts](../../src/judge-code/explain.ts)).

## Completion

1. Rerun with explain output on the files that showed the problem. Every match you expected appears with a verdict and no `error`.
2. The matches that should be reported say `reported`, and the others say `not reported`.
3. Turn explain output off again unless a CI step reads it.

## 出典

- [explain.boundary.test.ts](../../src/explain.boundary.test.ts)
- [failure.boundary.test.ts](../../src/failure.boundary.test.ts)
- [locate.ts](../../src/judge-code/locate.ts)
- [asks.ts](../../src/decision/asks.ts)
- [database.ts](../../src/saved-answers/database.ts)
