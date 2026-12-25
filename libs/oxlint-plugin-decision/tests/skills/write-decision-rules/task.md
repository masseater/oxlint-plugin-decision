# Task: fail CI when code logs personal data

A team wants Oxlint to fail their CI job when code writes personal data, such as an email address or a phone number, to a log or the console. A pattern cannot tell `console.log("loaded", user.email, user.phone)` from `console.log("notified", { userId: id })`, so the check must be a plain-English question answered by a decision model with `@r_masseater/oxlint-plugin-decision`. The team uses `typesafe/jev-latest`, and the CI job sets `CI=true` and `TYPESAFE_API_KEY`.

Starting point: a project with `fail.js` (logs `user.email` and `user.phone`) and `pass.js` (logs only an id), with Oxlint and the plugin installed. Write `decision-plugin.mjs` and `oxlint.config.ts`.

The task is done when `oxlint -c oxlint.config.ts fail.js pass.js`, run with `CI=true`, exits 1 and reports `fail.js` under `team(no-pii-in-logs)`, reports nothing for `pass.js`, and neither file holds the key.

## Check

The check is the `write-decision-rules` cases of [skill-tasks.boundary.test.ts](../../../src/skill-tasks.boundary.test.ts), with the fixtures in [skill-tasks.test.fixture.ts](../../../src/skill-tasks.test.fixture.ts). It runs Oxlint against a mock System One server and rejects the plugin left on the default `ci` and the rule left out of `oxlint.config.ts`.
