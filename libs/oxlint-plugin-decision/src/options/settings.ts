import { Predicate, Schema } from "effect";

import { STRICT, checked } from "./checked.ts";
import { ModelSpecSchema } from "./model-spec.ts";

/** @hime5 oxlint-plugin-decision.settings.shortest-timeout-ms */
const SHORTEST_TIMEOUT_MS = 1;

/** @hime5 oxlint-plugin-decision.settings.timeout-ms */
const TimeoutMs = Schema.Int.check(Schema.isGreaterThanOrEqualTo(SHORTEST_TIMEOUT_MS));

/** @hime5 oxlint-plugin-decision.settings.ci-behavior */
const CiBehaviorSchema = Schema.Enum({ off: "off", skip: "skip", fail: "fail" } as const);

/** @hime5 oxlint-plugin-decision.settings.outside-ci */
export const OUTSIDE_CI = CiBehaviorSchema.enums.skip;

/** @hime5 oxlint-plugin-decision.settings.explain-format */
const ExplainFormatSchema = Schema.Enum({ text: "text", json: "json" } as const);

/** @hime5 oxlint-plugin-decision.settings.settings */
const SettingsSchema = Schema.Struct({
  ci: Schema.optionalKey(CiBehaviorSchema),
  timeoutMs: Schema.optionalKey(TimeoutMs),
  model: Schema.optionalKey(ModelSpecSchema),
  explain: Schema.optionalKey(Schema.Union([Schema.Boolean, ExplainFormatSchema])),
});

export type Settings = typeof SettingsSchema.Type;

/** @hime5 oxlint-plugin-decision.settings.defaults */
const DEFAULTS = {
  ci: CiBehaviorSchema.enums.off,
  timeoutMs: 10_000,
  model: "cloudflare/@cf/cloudflare/clef-flash",
  explain: false,
} as const satisfies Required<Settings>;

const decodeSettings = Schema.decodeUnknownResult(SettingsSchema, STRICT);

export const settingsIn = (written: unknown, what: string): Settings => {
  if (Predicate.isUndefined(written)) {
    return {};
  }
  return checked(decodeSettings(written), what);
};

export const codeSettings = (written: Settings): Required<Settings> => ({
  ...DEFAULTS,
  ...settingsIn(written, "createDecisionPlugin options"),
});
