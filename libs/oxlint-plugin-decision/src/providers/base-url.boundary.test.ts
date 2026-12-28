import { it } from "@effect/vitest";
import { strictEqual } from "@effect/vitest/utils";
import { ConfigProvider, Effect } from "effect";

import { baseUrlFrom } from "./base-url.ts";

/** @hime5 oxlint-plugin-decision.test.base-url.fallback */
const FALLBACK = "http://127.0.0.1/fallback";

/** @hime5 oxlint-plugin-decision.test.base-url.cases */
const CASES = [
  { name: "a URL that is not set", env: {}, url: FALLBACK },
  { name: "an empty URL", env: { BASE_URL: "" }, url: FALLBACK },
  { name: "a blank URL", env: { BASE_URL: " \n" }, url: FALLBACK },
  {
    name: "a URL with space and slashes at its end",
    env: { BASE_URL: " http://127.0.0.1/own// " },
    url: "http://127.0.0.1/own",
  },
] as const;

const readsTheUrl = Effect.fn(function* test({ env, url }: (typeof CASES)[number]) {
  const read = yield* baseUrlFrom({ env: "BASE_URL", fallback: FALLBACK }).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env })),
  );
  strictEqual(read, url);
});

it.effect.each(CASES)("$name gives a base URL", readsTheUrl);
