# Decision-model lint rules

This repository holds an Oxlint plugin whose rules are plain-English questions answered by decision models, and a package of preset rules for it. [masseater/msch](github:masseater/msch) depends on both through npm.

Follow `mstyle`, a skill in the `mstyle` plugin of [masseater/agent-plugins](github:masseater/agent-plugins) that says which skills to load in each situation.

Each workspace has its own AGENTS.md with the rules that apply only there. Read it before changing that workspace.

## Tech stack

The base stack is TypeScript 7, Effect and Vite+.

## Commands

- `vp run ci` runs every check and every test. The `verify` workflow runs it on each push to main; tests do not run before a push.
- After a change, run `vp run -r test`, which builds the packages first. To run one test, run `vp run -r build` and then `vp test run <file>` in that package's directory, because the boundary tests run the build in `dist/`.

## Rules

- Build every check of the repository into msch. Do not create checks anywhere else.
- Do not write the owner's email address in this repository.
- The preset package takes the plugin package as a peer and never copies it.
