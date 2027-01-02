import { library } from "@r_masseater/msch/library";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  presets: { oracles: true, "published-library": { installSize: "0 B" } },
  pack: await library({ directory: import.meta.dirname }),
  test: { testTimeout: 120_000 },
  run: {
    tasks: {
      build: { command: "vp pack", cache: lockedCache() },
      test: {
        command: "vp test run",
        dependsOn: ["build", "@r_masseater/oxlint-plugin-decision#build"],
        cache: lockedCache(),
      },
    },
  },
});
