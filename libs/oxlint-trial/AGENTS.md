# @r_masseater/oxlint-trial

This private workspace runs the built plugin in a real oxlint against a fake decision provider, so that a test of the plugin says only which rule, which code and which reply lead to which report.

A test reads the plugin from `dist` of `libs/oxlint-plugin-decision`, as a user does. Never import the plugin's source here. Each entry hides one thing: how oxlint is started, how a project is laid out, how the providers speak HTTP, how a server answers that is no provider, how a model writes an answer, and how to read what oxlint printed, what `explain` printed and what was saved.
