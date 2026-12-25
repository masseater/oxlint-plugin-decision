# Task: check notes in CI

A team keeps standing rules in `notes.md` and wants CI to fail when a note records finished work instead of a rule. Oxlint does not lint Markdown, so they want a Node.js script, `check-notes.mjs`, that asks a decision model with `@r_masseater/oxlint-plugin-decision`. The team uses `typesafe/jev-latest`, and the CI job sets `CI=true` and `TYPESAFE_API_KEY`.

The task is done when, with `CI=true`, `node check-notes.mjs` exits 1 and prints `notes.md:<line>:` for a note that records finished work, exits 0 for a note that states a rule, and exits 1 when the credentials are missing instead of passing unchecked.

## Check

The check is the `judge-text-with-decision-rules` cases of [skill-tasks.boundary.test.ts](../../../src/skill-tasks.boundary.test.ts). It rejects a script that leaves `ci` at its default and a script that treats an unknown result as a pass.
