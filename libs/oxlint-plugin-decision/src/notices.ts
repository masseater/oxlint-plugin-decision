import { Console, Effect } from "effect";

import { TOOL_NAME } from "#/tool-name.ts";

/** @hime5 oxlint-plugin-decision.notices.given */
const given = new Set<string>();

export const noteFirst = (notice: string): Effect.Effect<boolean> =>
  Effect.sync(() => {
    const isFirst = !given.has(notice);
    given.add(notice);
    return isFirst;
  });

export const warnOnce = Effect.fn(function* warnOnce(notice: string, message: string) {
  if (yield* noteFirst(notice)) {
    yield* Console.warn(`${TOOL_NAME}: ${message}`);
  }
});

export const warnOfTroubles = (troubles: readonly string[]): Effect.Effect<void> =>
  Effect.forEach(troubles, (trouble) => warnOnce(trouble, trouble), {
    concurrency: 1,
    discard: true,
  });
