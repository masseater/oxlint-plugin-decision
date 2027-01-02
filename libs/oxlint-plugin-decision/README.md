# @r_masseater/oxlint-plugin-decision

> [!WARNING]
> This package is experimental. Use at your own risk.

An [Oxlint](https://oxc.rs/docs/guide/usage/linter.html) plugin that turns a plain-English question about your code into a lint rule and lets a decision model answer it.

A decision model does not write text. It returns a probability for a yes/no question, which makes it fast and cheap enough to run over a codebase. The default is [Clef](https://developers.cloudflare.com/workers-ai/models/clef-flash/) on Cloudflare Workers AI. Jev through the Typesafe System One API, and any decision model that [OpenRouter](https://openrouter.ai/docs/api-reference/decisions) serves, also work. Requests to OpenRouter go through Cloudflare AI Gateway. The plugin never asks a chat model.

This is a fork of [oxlint-plugin-jev](https://github.com/wobsoriano/oxlint-plugin-jev) by [Robert Soriano](https://github.com/wobsoriano).

## Core Concepts

- **Rule**: a question about a top-level statement, a function, a call or a JSX element, where yes means a problem. Every match is sent to the model with the question, always in full. A rule can show the model a whole file only when it sets `letTheModelReadTheWholeFile: true`.
- **Cutoff**: the probability of yes at which a match is reported. It is 0.9 unless the rule moves it with a signed `cutoffOffset`.

## Install

Node.js 26.13.1 or later and Oxlint 1.94 or later are required.

```sh
vp add -D oxlint @r_masseater/oxlint-plugin-decision
export CLOUDFLARE_ACCOUNT_ID="..."
export CLOUDFLARE_API_TOKEN="..."   # an account API token with Workers AI Read
```

`vp` is the CLI of [Vite+](https://viteplus.dev/guide); `pnpm add -D` and `npm install -D` take the same package names.

Without the two variables, the plugin warns once and reports nothing.

## Write your rules

The plugin ships no rules of its own; [@r_masseater/oxlint-plugin-decision-preset](https://www.npmjs.com/package/@r_masseater/oxlint-plugin-decision-preset) has a few that fit most projects. Write yours in a plugin file.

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
    }),
    defineDecisionRule({
      id: "name-matches-behavior",
      target: "function",
      question:
        "Does this function's name describe only reading or fetching data (for example get, find, load or fetch), while its body also writes, logs or sends something?",
      context: { scope: "enclosing", kind: "class" },
    }),
  ],
});
```

Load that file and turn each rule on as `<plugin name>/<rule id>`. The plugin name defaults to `decision`.

```ts
// oxlint.config.ts
import { defineConfig } from "oxlint";

export default defineConfig({
  jsPlugins: ["./decision-plugin.mjs"],
  ignorePatterns: ["decision-plugin.mjs", "oxlint.config.ts"],
  rules: {
    "team/no-pii-in-logs": "error",
    "team/name-matches-behavior": "error",
  },
});
```

With `vp lint` of Vite+, put the same object under `lint` in `vite.config.ts`, with `vite.config.ts` in place of `oxlint.config.ts` in `ignorePatterns`; `vp lint` does not read `oxlint.config.ts`.

Oxlint lints `node_modules` unless a `.gitignore` names it, and each match there is a paid question. In a project without one, add `node_modules` to `ignorePatterns`.

Rules that ask about the same code with the same `context` share a request, so another one adds a question and no request, up to 64 questions in a request. Jev gets the questions about different code of a file together too. A request holds no more than the model can read at once, counted as 2 bytes a token: 49,152 bytes for `clef-flash` and between 128,000 and 131,072 bytes for the other models. Code that does not fit even with a single question, or that a Clef model says it could not read whole, such as long runs of digits, is reported, whatever `ci` says, until it is split.

Answers are saved in the folder `node_modules/.cache/oxlint-plugin-decision`, and the same question about the same code is not asked again, wherever in the project that code is.

## Run the rules in CI

When the `CI` environment variable is set, the plugin asks no model and every rule passes, unless `createDecisionPlugin` or `settings.<plugin name>` in `oxlint.config.ts` sets `ci`:

- `ci: "fail"` asks in CI, and fails the run when the credentials are missing or a question gets no answer, with the reason on stderr too. An answer that says the credit or budget is spent only warns.
- `ci: "skip"` asks in CI, and only warns about those questions, as every run outside CI does. The code they ask about passes.

To run a rule only where an environment variable is set, give it `env: ["NAME"]`. To ask no model for any rule, set `OXLINT_PLUGIN_DECISION` to `off`, `no`, `false` or `0`.

## Use another model

Set `model` for the plugin or for one rule. The types and the settings check accept only these decision models.

| Model                                                                                                                                               | Credentials                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `cloudflare/@cf/cloudflare/clef`, `cloudflare/@cf/cloudflare/clef-2`, `cloudflare/@cf/cloudflare/clef-flash`, `cloudflare/@cf/cloudflare/clef-omni` | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`                       |
| `typesafe/jev-latest`, `typesafe/jev-preview`, `typesafe/jev-<major>.<minor>.<patch>`                                                               | `TYPESAFE_API_KEY`                                                    |
| `openrouter/<vendor>/<model>`                                                                                                                       | `OPENROUTER_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` |

The default is `cloudflare/@cf/cloudflare/clef-flash`. The part after `openrouter/` goes to OpenRouter as it is, so use an id from its [list of decision models](https://openrouter.ai/api/v1/models?output_modalities=decisions). Any other model fails at the first request. The Cloudflare token for it needs the permission `AI Gateway Run`, and the key of OpenRouter pays for the answers.

These variables are optional.

| Variable                                                              | Effect                                                                                                                                              |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_AI_GATEWAY_ID`                                            | The [AI Gateway](https://developers.cloudflare.com/ai-gateway/) that requests to Cloudflare and OpenRouter go through, `default` when it is not set |
| `CLOUDFLARE_AI_GATEWAY_COLLECT_LOG`                                   | `true` lets the AI Gateway keep a log of the requests, which hold your code                                                                         |
| `NODE_USE_ENV_PROXY`                                                  | `1` makes Node.js send the requests through the proxy in `HTTPS_PROXY`, which it ignores otherwise                                                  |
| `CLOUDFLARE_API_BASE_URL`, `TYPESAFE_BASE_URL`, `OPENROUTER_BASE_URL` | Another HTTP endpoint that serves the same API, without a user name, password, query or fragment in the URL. Redirects are not followed             |

Requests to Cloudflare and OpenRouter also carry the tool's name, the repository's owner and name, and where the run happens (such as `local` or `github-actions`) in the `cf-aig-metadata` header.

When `OTEL_TRACES_EXPORTER` is `otlp` and `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` or `OTEL_EXPORTER_OTLP_ENDPOINT` is set, each run that asks a model sends OpenTelemetry traces to that endpoint; a run that finds every answer saved sends none. They hold the request URLs, which include the Cloudflare account id, and the SQL statements for the saved answers, but not your code or credentials. An endpoint that does not answer delays the end of the run by up to 3.5 seconds, or by the milliseconds in `OTEL_EXPORTER_OTLP_TRACES_TIMEOUT`.

## Agent skills

The package ships agent skills for writing and tuning rules in `skills/`. Add `permissions: { "@r_masseater/oxlint-plugin-decision": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links them into the skill directories of your agents.

## Published to

npm: [@r_masseater/oxlint-plugin-decision](https://www.npmjs.com/package/@r_masseater/oxlint-plugin-decision)

## License

MIT.
