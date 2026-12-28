# Task: turn on the decision preset

Our app lints with `vp lint` (Oxlint). We want the two preset rules of `@r_masseater/oxlint-plugin-decision-preset`, `exclusive-status` as an error and `unnecessary-use-effect` as a warning, without writing any question of our own.

Starting point: a project with Oxlint, `@r_masseater/oxlint-plugin-decision` and the preset installed. Write `oxlint.config.ts`.

The task is done when the default export of `oxlint.config.ts` loads the ready-made plugin of the preset and turns on both rules under the ids the plugin gives them.

## Check

The check is [skill-tasks.boundary.test.ts](../../../src/skill-tasks.boundary.test.ts). It runs Oxlint with the expected solution, and checks that Oxlint refuses a config with the package root as a plugin and one with the `decision` prefix.
