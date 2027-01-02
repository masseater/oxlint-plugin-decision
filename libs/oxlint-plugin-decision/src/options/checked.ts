import { Option, Result } from "effect";
import type { Schema } from "effect";

import { optionsError } from "#/options-error.ts";

/** @hime5 oxlint-plugin-decision.checked.strict */
export const STRICT = { onExcessProperty: "error" } as const;

export const checked = <Value>(
  decoded: Result.Result<Value, Schema.SchemaError>,
  what: string,
): Value =>
  Result.getOrThrowWith(decoded, ({ message }) => optionsError(`invalid ${what}: ${message}`));

export const allowed = <Value>(value: Value, complaint: Option.Option<string>): Value =>
  Option.match(complaint, {
    onNone: () => value,
    onSome: (message) => Result.getOrThrowWith(Result.fail(message), optionsError),
  });
