import { library } from "@r_masseater/msch/library";
import { LOCKED } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: {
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
      build: { command: "vp pack", cache: LOCKED },
      test: { command: "vp test run", dependsOn: ["build"], cache: LOCKED },
    },
  },
});
