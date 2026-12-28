import { exclusiveStatus } from "./exclusive-status.ts";
import { unnecessaryUseEffect } from "./unnecessary-use-effect.ts";

export { exclusiveStatus } from "./exclusive-status.ts";
export { unnecessaryUseEffect } from "./unnecessary-use-effect.ts";

/** @hime5 oxlint-plugin-decision-preset.index.preset-rules */
export const presetRules: readonly [typeof exclusiveStatus, typeof unnecessaryUseEffect] = [
  exclusiveStatus,
  unnecessaryUseEffect,
];
