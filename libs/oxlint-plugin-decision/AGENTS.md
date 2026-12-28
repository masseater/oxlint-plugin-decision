# @r_masseater/oxlint-plugin-decision

This workspace is an Oxlint plugin that asks decision models whether code follows rules written in plain English.

Make no calls other than to decision models. The plugin calls only the Jev family through the Typesafe System One API, only the Clef family through Cloudflare Workers AI, and any decision model through the OpenRouter Decisions API. Do not add chat models, chat completions or OpenAI-compatible endpoints, and do not ask chat models yes/no questions with logprobs.

When moving the plugin to another provider or platform, do not swap the model for another kind. If the platform has no decision model, ask the owner. Do not write the choice of models into skills or other repository documents. This rule lives in this file.

The tests run the build in `dist/`, so run `vp run -r build` after changing `src/`. `vp run test:live` asks the real providers, with the keys in the environment.
