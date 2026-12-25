# @r_masseater/oxlint-plugin-decision

> [!WARNING]
> This package is experimental. Use at your own risk.

[Oxlint](https://oxc.rs/docs/guide/usage/linter.html) rules written in plain English, answered by decision models.

The default is [Clef](https://developers.cloudflare.com/workers-ai/models/clef-flash/) on Workers AI through [Cloudflare AI Gateway](https://developers.cloudflare.com/ai-gateway/).
Jev through the Typesafe System One API, and any decision model that [OpenRouter](https://openrouter.ai/docs/api-reference/decisions) serves, also work.
It never asks a chat model.

A rule is a question about a function, a call, a JSX element or a whole file. Each match is sent to one or more decision models with the question. The plugin reports an error when the probability of yes clears the cutoff, which is 0.9 for every rule unless the rule moves it by a signed `cutoffOffset`.

Decision models do not write text. They return a probability for a yes/no question, or pick one of the options you list. That makes them fast and cheap enough to run over a codebase. It is also why every rule here is a yes/no question.

This is a fork of [oxlint-plugin-jev](https://github.com/wobsoriano/oxlint-plugin-jev) by [Robert Soriano](https://github.com/wobsoriano). It asks Clef on Workers AI, Jev through the Typesafe System One API, or a decision model on OpenRouter.

## Core Concepts

- **Question rule**: a rule written in plain English about a function, a call, a JSX element or a file.
- **Decision model**: a model that returns a probability or picks a listed option, never free text.
- **Cutoff**: the probability an answer must reach to be reported, 0.9 unless `cutoffOffset` moves it.

## Install

```sh
vp add -D oxlint @r_masseater/oxlint-plugin-decision
export CLOUDFLARE_ACCOUNT_ID="..."
export CLOUDFLARE_API_TOKEN="..."   # an account API token with Workers AI Read
```

The default model, `cloudflare/@cf/cloudflare/clef-flash`, runs on Workers AI and needs no other key. Requests go through the AI Gateway named `default`, or the one in `CLOUDFLARE_AI_GATEWAY_ID`. Without the two variables, the plugin warns once and reports nothing.

The types and the settings check accept only the decision models in this table.

| Model                                                                 | Reads                                                  |
| --------------------------------------------------------------------- | ------------------------------------------------------ |
| `cloudflare/@cf/cloudflare/clef`, `clef-2`, `clef-flash`, `clef-omni` | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`        |
| `typesafe/jev-latest`, `jev-preview`, `jev-<major>.<minor>.<patch>`   | `TYPESAFE_API_KEY`, `TYPESAFE_BASE_URL` (optional)     |
| `openrouter/<vendor>/<model>`                                         | `OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL` (optional) |

`TYPESAFE_BASE_URL` points the `typesafe` provider at any endpoint that serves System One.

The `openrouter` provider sends the part after `openrouter/` to the OpenRouter Decisions API as it is, so a model OpenRouter adds works without a release of this package. [The list of decision models](https://openrouter.ai/api/v1/models?output_modalities=decisions) is public. A model that is not a decision model fails at the first request. `OPENROUTER_BASE_URL` points the provider at any endpoint that serves the same API.

## Write your rules

The plugin ships no rules of its own; [@r_masseater/oxlint-plugin-decision-preset](https://www.npmjs.com/package/@r_masseater/oxlint-plugin-decision-preset) has a few that fit most projects. You write each rule with `defineDecisionRule` in a plugin file of your own and pass the rules to `createDecisionPlugin`. Then you load that file from `oxlint.config.ts`.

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

Each rule becomes an oxlint rule named `<plugin name>/<rule id>`. You turn rules on and set their severity one by one, like any other oxlint rule. The plugin name defaults to `decision`.

```ts
// oxlint.config.ts
import { defineConfig } from "oxlint";

export default defineConfig({
  jsPlugins: ["./decision-plugin.mjs"],
  rules: {
    "team/no-pii-in-logs": "error",
    "team/name-matches-behavior": "warn",
  },
});
```

Jev gets the questions about a file in one request, and the other models get one request for each snippet with every question about it, so another rule about the same code adds a question and no request. Answers are saved in `node_modules/.cache/oxlint-plugin-decision/answers.db`. The same question about the same code is not asked again, wherever in the project that code is.

When the `CI` environment variable is set, the plugin asks no model and every rule passes, unless `createDecisionPlugin` or `settings.<plugin name>` in `oxlint.config.ts` has `ci`. With `ci: "fail"` it asks in CI and fails the run when a question gets no answer; with `ci: "skip"` it asks and only warns about those questions.

A rule with `env: ["NAME"]` runs only while every listed environment variable is set. Setting `OXLINT_PLUGIN_DECISION=off` asks no decision model for any rule.

## Credits

The rules that check a claim the code makes about itself are adapted from [jev-lint](https://github.com/mizchi/jev-lint) by mizchi.

## Agent skills

The package ships agent skills in `skills/`. Add `permissions: { "@r_masseater/oxlint-plugin-decision": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links them into the skill directories of your agents.

## License

MIT.
