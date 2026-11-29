# @r_masseater/oxlint-plugin-decision

> [!WARNING]
> This package is experimental. Use at your own risk.

[Oxlint](https://oxc.rs/docs/guide/usage/linter.html) rules written in plain English, answered by decision models.

The default is [Clef](https://developers.cloudflare.com/workers-ai/models/clef-flash/) on Workers AI through [Cloudflare AI Gateway](https://developers.cloudflare.com/ai-gateway/).
Jev through the Typesafe System One API also works.
It never asks a chat model.

A rule is a question about a function, a call, a JSX element or a whole file. Each match is sent to one or more decision models with the question. The plugin reports an error when the answer the rule cares about clears its cutoff.

Decision models do not write text. They return a probability for a yes/no question, or pick one of the options you list. That makes them fast and cheap enough to run over a codebase. It is also why every rule here is a question with a fixed set of answers.

This is a fork of [oxlint-plugin-jev](https://github.com/wobsoriano/oxlint-plugin-jev) by [Robert Soriano](https://github.com/wobsoriano). It asks Clef on Workers AI or Jev through the Typesafe System One API.

## Install

```sh
npm i -D oxlint @r_masseater/oxlint-plugin-decision
export CLOUDFLARE_ACCOUNT_ID="..."
export CLOUDFLARE_API_TOKEN="..."   # an account API token with Workers AI Read
```

The default model, `cloudflare/@cf/cloudflare/clef-flash`, runs on Workers AI and needs no other key. Requests go through the AI Gateway named `default`, or the one in `CLOUDFLARE_AI_GATEWAY_ID`. Without the two variables, the plugin warns once and reports nothing.

The types and the settings check accept only the decision models in this table.

| Model                                                       | Reads                                              |
| ----------------------------------------------------------- | -------------------------------------------------- |
| `cloudflare/@cf/cloudflare/clef`, `clef-flash`, `clef-omni` | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`    |
| `typesafe/jev-latest`, `typesafe/jev-<major>.<minor>`       | `TYPESAFE_API_KEY`, `TYPESAFE_BASE_URL` (optional) |

`TYPESAFE_BASE_URL` points the `typesafe` provider at any endpoint that serves System One.

## Write your rules

The plugin ships no rules of its own. You write each rule with `defineDecisionRule` in a plugin file of your own and pass the rules to `createDecisionPlugin`. Then you load that file from `oxlint.config.ts`. For ready-made rules, use a [preset](#use-a-preset).

To judge text outside oxlint, such as a Markdown file, call `judgeText({ rule, text, model, timeoutMs, env })`. It returns `violation` with the line, `pass` or `unknown` with the reason, and uses the same cache as the lint rules.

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
    defineDecisionRule({
      id: "name-matches-behavior",
      target: "function",
      question:
        "Does this function's name describe only reading or fetching data (for example get, find, load or fetch), while its body also writes, logs or sends something?",
      cutoff: 0.8,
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

The rules you turn on share one request per file and model, so turning on more rules does not add requests.

## Use a preset

Point `jsPlugins` at a preset and turn on its rules. Each rule is its own oxlint rule, named `decision-presets/<id>`, so you choose which ones run and at what severity. Settings such as `model`, `ci` and `timeoutMs` go under `settings["decision-presets"]` and apply to every rule of the preset.

```ts
// oxlint.config.ts
import { defineConfig } from "oxlint";

export default defineConfig({
  jsPlugins: ["@r_masseater/oxlint-plugin-decision/presets/recommended"],
  rules: {
    "decision-presets/no-pii-in-logs": "error",
    "decision-presets/no-prompt-injection": "error",
    "decision-presets/no-hardcoded-secrets": "error",
  },
});
```

A preset decides which rules the plugin registers. A rule turns on only when you list it under `rules`.

| Preset        | Import path                                               | Rule prefix         | What it is for                                                                                             | Run it as                            |
| ------------- | --------------------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `recommended` | `@r_masseater/oxlint-plugin-decision/presets/recommended` | `decision-presets/` | Security problems that should never ship: personal data in logs, prompt injection, hard-coded secrets.     | `"error"`                            |
| `strict`      | `@r_masseater/oxlint-plugin-decision/presets/strict`      | `decision-presets/` | `recommended` plus code that breaks a promise its name makes, hidden failures, and tests that cannot fail. | `"error"`                            |
| `review-only` | `@r_masseater/oxlint-plugin-decision/presets/review-only` | `decision-presets/` | Judgment calls worth a look in review, mostly text that misdescribes the code next to it.                  | `"warn"`                             |
| `ai-slop`     | `@r_masseater/oxlint-plugin-decision/presets/ai-slop`     | `decision-ai-slop/` | Padding that coding agents tend to leave behind.                                                           | `"warn"`, `"error"` for placeholders |

The package root (`@r_masseater/oxlint-plugin-decision/presets`) is the `recommended` preset.

## Credits

The rules that check a claim the code makes about itself are adapted from [jev-lint](https://github.com/mizchi/jev-lint) by mizchi.

## Agent skills

The package ships agent skills in `skills/`. Add `permissions: { "@r_masseater/oxlint-plugin-decision": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links them into the skill directories of your agents.

## License

MIT.
