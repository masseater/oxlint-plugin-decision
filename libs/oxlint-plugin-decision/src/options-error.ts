import { Schema } from "effect";

import { TOOL_NAME } from "#/tool-name.ts";

const taggedError = Schema.TaggedError;

class OptionsError extends taggedError<OptionsError, { readonly brand: unique symbol }>()(
  "OptionsError",
  { message: Schema.String },
) {}

export const optionsError = (message: string): Error =>
  OptionsError.make({ message: `${TOOL_NAME}: ${message}` });
