import type { RuleOptionsSchema } from "@oxlint/plugins";
import { JsonSchema, Predicate, Schema } from "effect";

import { STRICT, checked } from "./checked.ts";
import { ModelSpecSchema } from "./model-spec.ts";

/** @hime5 oxlint-plugin-decision.rule-options.rule-options */
const RuleOptions = Schema.Struct({ model: Schema.optionalKey(ModelSpecSchema) });

const decodeRuleOptions = Schema.decodeUnknownResult(RuleOptions, STRICT);

export const ruleOptionsSchema = (): RuleOptionsSchema => {
  const { schema } = JsonSchema.toDocumentDraft07(Schema.toJsonSchemaDocument(RuleOptions, STRICT));
  return [schema];
};

export const ruleOptionsIn = (written: unknown, id: string): typeof RuleOptions.Type => {
  if (Predicate.isUndefined(written)) {
    return {};
  }
  return checked(decodeRuleOptions(written), `options for rule "${id}"`);
};
