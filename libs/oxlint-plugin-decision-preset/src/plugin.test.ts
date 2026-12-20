import { it } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Effect, Record as Rec } from "effect";

import plugin from "./plugin.ts";

it.effect("the plugin offers every rule of the preset under the preset name", () =>
  Effect.sync(() => {
    deepStrictEqual(plugin.meta.name, "decision-preset");
    deepStrictEqual(Rec.keys(plugin.rules), ["exclusive-status", "unnecessary-use-effect"]);
  }),
);
