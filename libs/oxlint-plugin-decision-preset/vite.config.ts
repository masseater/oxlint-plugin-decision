import { library } from "@r_masseater/msch/library";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: {
    oracles: true,
    publish: { installSize: "0 B" },
  },
  pack: await library({
    directory: import.meta.dirname,
    entry: { plugin: "src/plugin.ts" },
  }),
  test: {
    include: ["src/**/*.test.ts"],
  },
  run: {
    tasks: {
      build: { command: "vp pack", cache: lockedCache() },
      test: { command: "vp test run", cache: lockedCache() },
    },
  },
});
