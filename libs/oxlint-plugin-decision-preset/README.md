# @r_masseater/oxlint-plugin-decision-preset

Rules for [@r_masseater/oxlint-plugin-decision](https://www.npmjs.com/package/@r_masseater/oxlint-plugin-decision) that are worth turning on in most projects. Each one is a question that a decision model answers about your code.

> [!WARNING]
> This package is experimental. Use at your own risk.

## Core Concepts

- **Preset rule**: a ready-written question worth asking in most projects.
- **Plugin**: the rules load as `decision-preset`, or can be added to a plugin of your own.

## Rules

- `exclusive-status` asks about a file. It reports one piece of state kept in several boolean flags or optional fields whose combinations can contradict each other, where a discriminated union with one status would do.
- `unnecessary-use-effect` asks about a call to `useEffect` or `useLayoutEffect`. It reports an effect that only derives a value, adjusts state, chains state updates, notifies a parent or runs what a user event caused, the cases that [You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect) shows how to write without an effect.

The questions and cutoffs are in `src/`. Both reports are written in Japanese; to change one, spread the rule and give it another `message`.

## Use

```sh
vp add -D oxlint @r_masseater/oxlint-plugin-decision @r_masseater/oxlint-plugin-decision-preset
```

Load the ready-made plugin and turn the rules on by name. The plugin is named `decision-preset`.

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

To put the rules into a plugin of your own, next to rules you wrote, import them:

```js
import { createDecisionPlugin } from "@r_masseater/oxlint-plugin-decision";
import { exclusiveStatus, unnecessaryUseEffect } from "@r_masseater/oxlint-plugin-decision-preset";

export default createDecisionPlugin({
  name: "team",
  rules: [exclusiveStatus, unnecessaryUseEffect],
});
```

The credentials and the models are the ones of the plugin; see its README. When the `CI` environment variable is set, the rules ask no model and pass; add `settings: { "decision-preset": { ci: "fail" } }` to `oxlint.config.ts` to ask in CI too.

## Agent skills

The package ships the agent skill `apply-decision-preset` in `skills/`. Add `permissions: { "@r_masseater/oxlint-plugin-decision-preset": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links it into the skill directories of your agents.

## Published to

npm: [@r_masseater/oxlint-plugin-decision-preset](https://www.npmjs.com/package/@r_masseater/oxlint-plugin-decision-preset)

## License

MIT.
