# oxlint-plugin-decision

![oxlint-plugin-decision logo](.github/logo.svg)

Check code on [Oxlint](https://oxc.rs/docs/guide/usage/linter) with rules written as plain-English questions that decision models answer. A question such as "Does this call write personal data to a log?" catches what no pattern can express.

A decision model does not write text. It returns a probability for a yes/no question, and Oxlint reports the code when the probability of yes is high enough. A chat model is never asked.

The repository publishes two npm packages:

- [@r_masseater/oxlint-plugin-decision](libs/oxlint-plugin-decision/README.md) is the plugin. It turns the questions you write into Oxlint rules.
- [@r_masseater/oxlint-plugin-decision-preset](libs/oxlint-plugin-decision-preset/README.md) is a set of ready-made rules for the plugin that are worth turning on in most projects.

## Start with the preset

Node.js 26.13.1 or later and Oxlint 1.94 or later are required.

The default model runs on [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/), so you need the id of a Cloudflare account and an account API token with Workers AI Read.

```sh
vp add -D oxlint @r_masseater/oxlint-plugin-decision @r_masseater/oxlint-plugin-decision-preset
export CLOUDFLARE_ACCOUNT_ID="..."
export CLOUDFLARE_API_TOKEN="..."
```

`vp` is the CLI of [Vite+](https://viteplus.dev/guide); `pnpm add -D` and `npm install -D` take the same package names.

```ts
// oxlint.config.ts
import { defineConfig } from "oxlint";

export default defineConfig({
  jsPlugins: ["@r_masseater/oxlint-plugin-decision-preset/plugin"],
  rules: {
    "decision-preset/exclusive-status": "error",
    "decision-preset/unnecessary-use-effect": "warn",
  },
});
```

Run `oxlint`. Without the two variables, or when the `CI` environment variable is set, no model is asked and every rule passes.

To ask in CI, use another model or write your own rules, read the [README of the plugin](libs/oxlint-plugin-decision/README.md).

The plugin is experimental, and a decision model can answer wrongly. Use it at your own risk.

## License

[AGPL-3.0](LICENSE) for the repository. Each package states its own license in its own directory.
