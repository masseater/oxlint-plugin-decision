---
name: apply-decision-preset
description: Use when a project that lints with Oxlint or `vp lint` of Vite+ wants rules of @r_masseater/oxlint-plugin-decision without writing questions of its own, namely exclusive-status (one piece of state kept in contradicting boolean flags) and unnecessary-use-effect (a useEffect that needs no effect). Covers loading the ready-made plugin from the /plugin subpath, the rule ids, putting the rules into a decision plugin of the project, changing a report message, and what the environment must provide.
---

# apply-decision-preset

`@r_masseater/oxlint-plugin-decision-preset` holds rules for the decision plugin that fit most projects. Each rule is a question a decision model answers about a statement or a call. The package root exports the rule objects; the subpath `/plugin` is a ready-made Oxlint plugin named `decision-preset`.

## Setup

Install the preset next to the plugin it extends and Oxlint. Add the peers explicitly when the package manager does not install them.

```sh
vp add -D oxlint @r_masseater/oxlint-plugin-decision @r_masseater/oxlint-plugin-decision-preset
```

Load the plugin from the `/plugin` subpath and turn each rule on by name. Rule ids start with the plugin name, `decision-preset`.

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

With `vp lint` of Vite+, put the same object under `lint` in `vite.config.ts`; `vp lint` does not read `oxlint.config.ts`.

```ts
import { defineConfig } from "vite-plus";

export default defineConfig({
  lint: {
    jsPlugins: ["@r_masseater/oxlint-plugin-decision-preset/plugin"],
    rules: { "decision-preset/exclusive-status": "error" },
  },
});
```

Oxlint lints `node_modules` unless a `.gitignore` names it, and each match there is a paid question. In a project without one, add `node_modules` to `ignorePatterns`.

Result: `oxlint` reports `decision-preset(exclusive-status)` on code that keeps one state in `isLoading`, `isError` and `data` together, and `decision-preset(unnecessary-use-effect)` on a `useEffect` that only copies a prop into state.

## Core Patterns

### Put the rules into a plugin of your own

Import the rule objects when the preset has to sit next to rules you wrote, or when the rule ids must keep a prefix of your choice.

```js
import { createDecisionPlugin } from "@r_masseater/oxlint-plugin-decision";
import { exclusiveStatus, unnecessaryUseEffect } from "@r_masseater/oxlint-plugin-decision-preset";

export default createDecisionPlugin({
  name: "team",
  rules: [exclusiveStatus, unnecessaryUseEffect],
});
```

The rule ids become `team/exclusive-status` and `team/unnecessary-use-effect`.

### Change a report message

The messages are Japanese. Spread the rule and give it another `message`; the question and the cutoff stay as they are.

```js
rules: [{ ...exclusiveStatus, message: "Use one status field instead of boolean flags." }];
```

## Common Mistakes

### HIGH: Loading the package root as a plugin

```json
{ "jsPlugins": ["@r_masseater/oxlint-plugin-decision-preset"] }
```

The root exports rule objects and no Oxlint plugin, so Oxlint cannot load it. Load `@r_masseater/oxlint-plugin-decision-preset/plugin`.

### HIGH: Writing the rule ids with the `decision` prefix

```json
{ "rules": { "decision/exclusive-status": "error" } }
```

The ready-made plugin is named `decision-preset`, so `decision/exclusive-status` matches no rule and Oxlint refuses the config. Write `decision-preset/exclusive-status`.

### MEDIUM: Expecting reports without model credentials

The preset has no credentials of its own. Without the variables of the model the plugin uses, the decision plugin warns once and reports nothing, which looks like clean code. Set them as the README of `@r_masseater/oxlint-plugin-decision` says.

### MEDIUM: Expecting reports in CI

When the `CI` environment variable is set, the plugin warns `CI is set, so no decision model is asked` and every rule passes. Turn the rules on in CI with the setting under the name of the plugin, and give the job the credentials.

```ts
export default defineConfig({
  jsPlugins: ["@r_masseater/oxlint-plugin-decision-preset/plugin"],
  settings: { "decision-preset": { ci: "fail" } },
  rules: { "decision-preset/exclusive-status": "error" },
});
```

## Completion

1. Run `oxlint` on a file with a `useEffect` that only copies a prop into state, with the credentials set. The output names `decision-preset(unnecessary-use-effect)`. A `Plugin 'decision-preset' not found` error means the `jsPlugins` entry or a rule key is wrong.
2. Run it with the credentials unset. A single warning that names the missing variables, and no reports, means the credentials are the only thing missing.
