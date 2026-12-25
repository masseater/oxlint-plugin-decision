# oxlint-plugin-decision

![oxlint-plugin-decision logo](.github/logo.svg)

Check code with rules written as plain-English questions that decision models answer, on [Oxlint](https://oxc.rs/docs/guide/usage/linter). A question such as "Does this call write personal data to a log?" catches what no pattern can express, at a speed and cost that fit a whole codebase.

A decision model does not write text. It returns a probability for a yes/no question, or picks one of the options you list. Each match of a rule goes to the model with the question, and Oxlint reports an error when the answer clears the cutoff, 0.9 by default. The default model is [Clef](https://developers.cloudflare.com/workers-ai/models/clef-flash/) on [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/). [Jev](https://docs.typesafe.ai/concepts/system-one) from Typesafe and any decision model on [OpenRouter](https://openrouter.ai/docs/api-reference/decisions) work as well. A chat model is never asked.

```text
@r_masseater/oxlint-plugin-decision          The plugin: define rules as questions and run them on Oxlint
@r_masseater/oxlint-plugin-decision-preset   Ready-made rules worth turning on in most projects
```

## Use the preset

Install Oxlint, the plugin and the preset, and give the plugin a Cloudflare account that can run Workers AI. `vp` is the CLI of [Vite+](https://viteplus.dev/guide); `pnpm add -D` and `npm install -D` take the same package names.

```sh
vp add -D oxlint @r_masseater/oxlint-plugin-decision @r_masseater/oxlint-plugin-decision-preset
export CLOUDFLARE_ACCOUNT_ID="..."
export CLOUDFLARE_API_TOKEN="..."
```

The token is an account API token with Workers AI Read. Without the two variables, the plugin warns once and reports nothing.

Load the preset as a JS plugin in `oxlint.config.ts` and turn its rules on by name.

```ts
import { defineConfig } from "oxlint";

export default defineConfig({
  jsPlugins: ["@r_masseater/oxlint-plugin-decision-preset/plugin"],
  rules: {
    "decision-preset/exclusive-status": "error",
    "decision-preset/unnecessary-use-effect": "warn",
  },
});
```

Running `oxlint` now sends each matching file or call to the model and reports the ones it flags. Answers are saved in the project, so the next run asks only about code that changed. When the `CI` environment variable is set, no model is asked and every rule passes; add `settings: { "decision-preset": { ci: "fail" } }` to ask in CI too.

## Write your own rules

A rule is a question about a function, a call, a JSX element or a whole file. Define it with `defineDecisionRule` and pass the rules to `createDecisionPlugin`.

```js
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
  ],
});
```

Load that file with `jsPlugins: ["./decision-plugin.mjs"]` and turn the rule on as `"team/no-pii-in-logs": "error"`. Models other than Clef and rules that run only when an environment variable is set are covered in the README of `@r_masseater/oxlint-plugin-decision` on [npm](https://www.npmjs.com/package/@r_masseater/oxlint-plugin-decision).

The reports of the preset rules are written in Japanese; spread a rule and give it another `message` to change one.

This plugin is experimental, and a decision model can answer wrongly. Use it at your own risk.

## License

[AGPL-3.0](LICENSE) for the repository. Each package states its own license in its own directory.
