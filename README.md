# oxlint-plugin-decision

![oxlint-plugin-decision logo](.github/logo.svg)

Check code on [Oxlint](https://oxc.rs/docs/guide/usage/linter) with rules written as plain-English questions that decision models answer. A question such as "Does this call write personal data to a log?" catches what no pattern can express.

A decision model does not write text. It returns a probability for a yes/no question, and Oxlint reports the code when the probability of yes is high enough. A chat model is never asked.

The repository publishes two npm packages:

- [@r_masseater/oxlint-plugin-decision](libs/oxlint-plugin-decision/README.md) is the plugin. It turns the questions you write into Oxlint rules.
- [@r_masseater/oxlint-plugin-decision-preset](libs/oxlint-plugin-decision-preset/README.md) is a set of ready-made rules for the plugin that are worth turning on in most projects.

To start with ready-made rules, follow [the setup of the preset](libs/oxlint-plugin-decision-preset/README.md#use); to write your own, follow [the README of the plugin](libs/oxlint-plugin-decision/README.md).

The plugin is experimental, and a decision model can answer wrongly. Use it at your own risk.

## License

[AGPL-3.0](LICENSE) for the repository. Each package states its own license in its own directory.
