# @r_masseater/oxlint-plugin-decision-preset

This workspace holds the rules of the decision plugin that are worth turning on in most projects, as plain `defineDecisionRule` objects and as a ready-made plugin.

Take the plugin package as a peer and never copy it. A rule here must make sense in a project that is not the owner's: do not write the owner's stack, library choices or repository names into a question. A rule that only the owner's stack needs belongs in the repository that uses it.
