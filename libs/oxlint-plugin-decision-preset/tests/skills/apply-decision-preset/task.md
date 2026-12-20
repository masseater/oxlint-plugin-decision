# Task: turn on the decision preset

Our app lints with `vp lint` (Oxlint). We want the two preset rules of `@r_masseater/oxlint-plugin-decision-preset`, `exclusive-status` as an error and `unnecessary-use-effect` as a warning, without writing any question of our own.

Starting point: a project with Oxlint, `@r_masseater/oxlint-plugin-decision` and the preset installed. Write `oxlint.config.ts`.

The task is done when the default export of `oxlint.config.ts` loads the ready-made plugin of the preset and turns on both rules under the ids the plugin gives them.

## Check

The check is [skill-tasks.test.ts](../../../src/skill-tasks.test.ts). It loads `oxlint.config.ts` with Node.js and grades the plugin entry and the rule ids, and rejects the package root as a plugin and the `decision` prefix.
Grade a consumer's file with `OXLINT_PLUGIN_DECISION_PRESET_CANDIDATE=<path to oxlint.config.ts> vp test run src/skill-tasks.test.ts` in this package.
