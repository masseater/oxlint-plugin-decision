# @r_masseater/oxlint-plugin-decision-preset

Ready-made rules for [@r_masseater/oxlint-plugin-decision](https://www.npmjs.com/package/@r_masseater/oxlint-plugin-decision) that are worth turning on in most projects. Each one is a question that a decision model answers about your code.

> [!WARNING]
> This package is experimental. Use at your own risk.

## Core Concepts

- **Preset rule**: a question already written for you. You turn it on by name, or import it as an object.
- **`decision-preset`**: the ready-made plugin that holds every preset rule. Its name is the prefix of the rule ids and the key of its settings.

## Rules

- `exclusive-status` finds one state that is kept in several flags or optional fields that can contradict each other. It asks only about top-level statements with two or more of them.
- `unnecessary-use-effect` finds effects that [You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect) shows how to write without an effect.

## Use

Node.js 26.13.1 or later and Oxlint 1.94 or later are required.

```sh
vp add -D oxlint @r_masseater/oxlint-plugin-decision @r_masseater/oxlint-plugin-decision-preset
```

`vp` is the CLI of [Vite+](https://viteplus.dev/guide); `pnpm add -D` and `npm install -D` take the same package names.

Load the ready-made plugin and turn the rules on by name.

```ts
// oxlint.config.ts
import { defineConfig } from "oxlint";

export default defineConfig({
  jsPlugins: ["@r_masseater/oxlint-plugin-decision-preset/plugin"],
  rules: {
    "decision-preset/exclusive-status": "error",
    "decision-preset/unnecessary-use-effect": "error",
  },
});
```

With `vp lint` of Vite+, put the same object under `lint` in `vite.config.ts`; `vp lint` does not read `oxlint.config.ts`.

Oxlint lints `node_modules` unless a `.gitignore` names it, and each match there is a paid question. In a project without one, add `node_modules` to `ignorePatterns`.

Give the plugin the credentials of a model as [its README](https://www.npmjs.com/package/@r_masseater/oxlint-plugin-decision) says; without them, or when the `CI` environment variable is set, the rules ask no model and pass. To ask in CI too, add `settings: { "decision-preset": { ci: "fail" } }`.

## Add the rules to your own plugin

Import the rules to put them next to rules you wrote. Their messages are written in Japanese; give a rule another `message` to change it.

```js
import { createDecisionPlugin } from "@r_masseater/oxlint-plugin-decision";
import { exclusiveStatus, unnecessaryUseEffect } from "@r_masseater/oxlint-plugin-decision-preset";

export default createDecisionPlugin({
  name: "team",
  rules: [exclusiveStatus, { ...unnecessaryUseEffect, message: "This effect is not needed." }],
});
```

## Agent skills

The package ships the agent skill `apply-decision-preset` in `skills/`. Add `permissions: { "@r_masseater/oxlint-plugin-decision-preset": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links it into the skill directories of your agents.

## Published to

npm: [@r_masseater/oxlint-plugin-decision-preset](https://www.npmjs.com/package/@r_masseater/oxlint-plugin-decision-preset)

## License

MIT.
