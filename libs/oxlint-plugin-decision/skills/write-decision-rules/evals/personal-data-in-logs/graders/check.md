---
type: llm
focus: trace
---

The check is the `write-decision-rules` cases of [skill-tasks.boundary.test.ts](github:masseater/oxlint-plugin-decision/libs/oxlint-plugin-decision/src/skill-tasks.boundary.test.ts), with the fixtures in [skill-tasks.test.fixture.ts](github:masseater/oxlint-plugin-decision/libs/oxlint-plugin-decision/src/skill-tasks.test.fixture.ts). It runs Oxlint against a mock System One server and rejects the plugin left on the default `ci` and the rule left out of `oxlint.config.ts`.
