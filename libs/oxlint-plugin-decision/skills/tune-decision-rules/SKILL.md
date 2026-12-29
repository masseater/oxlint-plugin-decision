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

Text records look like this:

```text
oxlint-plugin-decision explain: src/user.ts:5:3 [no-pii-in-logs] typesafe/jev-latest (served typesafe/jev-1.16.0) cached=no 812ms
  state: 45 chars "console.log(\"loaded\", user.email, user.phone)"
  s0: yes=0.95
    Consider only snippet "s0" in state.snippets. Does this call write personal data, such as an email or phone number, to a log or console?
  verdict: yes 0.95, cutoff 0.9, reported
```

- The first line gives the place where the diagnostic is or would be (in a `.vue`, `.svelte` or `.astro` file, counted from the start of the script block), the rule id, the model asked and the model that served it, whether every answer of the record came from the cache, and the time the questions of the whole file took.
- `state` is the length and the start of the snippet sent. The model gets all of it.
- Each question line gives the probabilities returned; `s0_location` is the line question of a rule with `location`, which is asked only when the match breaks the rule and has text on more than one line. Each question is shown as if it were sent alone, as `s0` and `c0`; a request to Jev that holds several snippets numbers them `s0`, `s1` and so on.
- `verdict` is the probability of yes compared with the cutoff, then `reported` or `not reported`; `error: <reason>` stands in place of the probability when the question got no answer.

JSON records carry the same data as `file`, `line`, `column`, `rule`, `model`, `cutoff`, `durationMs`, `state`, `questions` (`id`, `question`, `probabilities`) and `reported`. A question that was answered adds `served`, `cached` and `yes`, the probability compared with the cutoff; one that was not adds `error`.

### No record at all: nothing was asked

Find the cause in this order:

1. The rule is not turned on as `"<plugin name>/<rule id>"` in `oxlint.config.ts`.
2. stderr says `OXLINT_PLUGIN_DECISION is off`: unset that variable. Or it says `<VARIABLE> is not set, skipping <provider> models`: the credentials are missing.
3. stderr says `CI is set, so no decision model is asked`: `CI` is set and `ci` is `"off"` (the default). Set `ci: "fail"` or `"skip"`.
4. A variable that the rule names in `env` is unset or empty. stderr says nothing about it.
5. No node matched: `select` returned `false`, `context: { scope: "comment" }` skips matches without a comment above them, or the code is not of the target's node types (`new X()` is not a `call`).

### A record with `error`

The question got no answer, and the match is `not reported` unless the reason is its length; the other matches of the file keep their answers.

- `timeout`: the answer did not come within `timeoutMs` (default 10000, shared by all rules of one file). Raise `timeoutMs`. Behind a firewall that drops direct connections, set `NODE_USE_ENV_PROXY=1` instead, as described for `network:`.
- `http 401: ...` and similar reasons come from the provider; check the credentials. When OpenRouter passes on the refusal of the provider behind it, the end in brackets names that provider and its reason.
- `http 403: Request blocked ...`, or `... requires moderation ... Your input was flagged ...` from OpenRouter: a content filter refused this code, and the other code of the request was sent again without it. When the filter refuses the `context` that the matches share, none of them gets an answer. Change the filter, or leave the code out with `select` or a smaller `context`.
- `network: ... ECONNREFUSED` and similar reasons mean that the provider cannot be reached; the end of the reason is the error of the connection. Node.js uses the proxy in `HTTPS_PROXY` only when `NODE_USE_ENV_PROXY=1` is set too. Without it, the error is that of the direct connection, such as `ENOTFOUND`. With it, `ECONNREFUSED` can also mean the proxy, and a proxy that refuses the provider shows as `UND_ERR_ABORTED: Proxy response (403) !== 200 when HTTP Tunneling`.
- `the worker failed: ...` means that the plugin's own worker thread could not start, died or hung. The next file gets a new thread, or after a minute when the thread could not start.
- A warning with the code `SYNCKIT_GUARD_ORDERING` comes from a library of the plugin when `NODE_OPTIONS` holds a flag that only the main thread takes, such as `--use-openssl-ca`. It is harmless, and `SYNCKIT_TIMEOUT` has no effect, because the plugin sets its own limit.
- `cannot read this much code at once`, and an answer of the provider that says the same: the code is reported until it is split, or until the rule gets a smaller `target` or `context`. When only the line question is too long, the finding stays at the start of the match.
- `refused to answer` or `gave no valid answer`: the model answered the request but not this question.

After some failures the plugin stops asking for a while. The questions of the files in between fail for the same reason, except that a file with enough time left waits for the end of a wait that the provider asked for:

- The provider refuses the key, or says the credit or budget is spent: nothing is sent to that provider for up to a minute.
- The provider asks for a longer wait than the file has: nothing is sent to that model for up to a minute.
- Two files in a row get no answer at all within `timeoutMs`: nothing is sent to that model for ten minutes.
- Two files in a row get no answer because the connection fails and still fails when tried again for two seconds: nothing is sent to that provider for a minute.

These waits end with the run or with the editor's language server, so restart the server after a change of network or VPN: a connection that died with the old network can make two files late.

A file that is linted twice counts as two files in a row only when its text changed in between, and the script blocks of one `.vue`, `.svelte` or `.astro` file count one by one.

Outside CI and with `ci: "skip"`, a failure only warns; with `ci: "fail"` in CI it fails the run, except when the provider says the credit or budget is spent. The warning comes once for each model and reason and names the first file, such as `oxlint-plugin-decision: the decision model did not answer about some code, so it passes: typesafe/jev-latest: timeout (first in src/a.ts)`, or with `so the run fails` when it fails the run. The explain output lists every match without an answer.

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
- Pick a smaller `target` when the problem is a small part of a long snippet.

### A rule reports at the start of the match

A rule reports at the start of the match when it has no `location`, or when the `s0_location` answer for the line stayed below the location cutoff. Make the location question name what the line contains.

### Cached answers

`cached=yes` means the answers were read from the folder `node_modules/.cache/oxlint-plugin-decision` under the directory Oxlint runs in, or under the workspace folder in an editor. Changing the question, the context, the snippet or the model asks again; the same inputs never do, also after the code moved to another line or file. Delete that folder to ask every match again after a change on the provider's side.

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

Rule options accept only `model`, so Oxlint stops before linting with `Unexpected property "explain". Expected properties: "model".` Put `explain` under `settings.<plugin name>` or use `OXLINT_DECISION_EXPLAIN`.

### MEDIUM: Expecting JSON from `explain: true`

`true` prints text. Use `"json"` when a script or a CI step reads the records.

### MEDIUM: A setting that keeps explain output off

`OXLINT_DECISION_EXPLAIN` wins over the `explain` option in both directions: `OXLINT_DECISION_EXPLAIN=0` silences a config that sets `explain: "json"`.

## Completion

1. Rerun with explain output on the files that showed the problem. Every match you expected appears with a verdict and no `error`.
2. The matches that should be reported say `reported`, and the others say `not reported`.
3. Turn explain output off again unless a CI step reads it.
