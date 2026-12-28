# Task: log every verdict as JSON

The `team/no-pii-in-logs` rule of the project works, but the team wants to tune its cutoff. They need the lint run to write, for every call the model was asked about, the verdict and whether it was reported, including the calls that were not reported, in a form a script can read.

Starting point: the `decision-plugin.mjs` that solves the [task of writing that rule](../write-decision-rules/task.md), and its `fail.js` and `pass.js`. Change `oxlint.config.ts` only.

The task is done when `oxlint -c oxlint.config.ts fail.js pass.js` still exits 1 and its output carries one JSON record with a verdict for the reported call in `fail.js` and one with `"reported": false` for a call in `pass.js`.

## Check

The check is the `tune-decision-rules` cases of [skill-tasks.boundary.test.ts](../../../src/skill-tasks.boundary.test.ts). It rejects `explain` set in the rule options and `explain: true`, which prints text.
