import { defineDecisionRule } from "@r_masseater/oxlint-plugin-decision";

import { mayHoldFlags } from "./flags.ts";

/** @hime5 oxlint-plugin-decision-preset.exclusive-status.rule */
export const exclusiveStatus = defineDecisionRule({
  id: "exclusive-status",
  target: "statement",
  select: mayHoldFlags,
  question:
    "Does this code represent one piece of state with several boolean flags or optional fields whose combinations can contradict each other, instead of one exclusive status expressed as a discriminated union? Answer no when every state is a single exclusive status, or when the code holds no such state. A violation needs two or more booleans or optional fields that describe the same piece of state; a single boolean value, parameter, return value or field is not a violation, and a union of objects told apart by a status or kind field is already an exclusive status. A constant configuration object whose shape a library fixes, such as an OpenFeature flag definition, holds no state and is not a violation. Fields that each stand on their own, so that every combination of them is valid, such as the optional filters of a search, the options of a request or independent settings, describe separate things and are not a violation.",
  message: "状態は排他的なstatusを持つ判別共用体で表し、booleanフラグの組を使わない。",
  location: {
    question:
      "Select the declaration of the boolean flags or optional fields that describe one piece of state.",
  },
});
