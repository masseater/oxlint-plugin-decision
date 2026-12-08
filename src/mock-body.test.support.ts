import { Schema } from "effect";

/**
 * Ending of the question references that ask where in a snippet a finding is.
 * @internal
 * @hime5 oxlint-plugin-decision.test.mock-body.location-suffix
 */
export const LOCATION_SUFFIX = "_location";

/** Shape of one question the plugin sends to the decision server. */
const QuestionSchema = Schema.Struct({
  type: Schema.String,
  instructions: Schema.String,
  criteria: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});

/** Texts keyed by reference, such as snippets and their contexts. */
const TextRecord = Schema.Record(Schema.String, Schema.String);

/**
 * Shape of the request body the mock decision server decodes.
 * @internal
 */
export const BodySchema = Schema.Struct({
  model: Schema.String,
  state: Schema.Struct({
    snippets: TextRecord,
    contexts: Schema.optionalKey(TextRecord),
  }),
  questions: Schema.Record(Schema.String, QuestionSchema),
});

/**
 * Decoded request the mock decision server answers.
 * @internal
 */
export type Body = typeof BodySchema.Type;

/**
 * Decoded question within a request to the mock decision server.
 * @internal
 */
export type Question = typeof QuestionSchema.Type;
