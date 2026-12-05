import { library } from "@r_masseater/msch/library";
import { LOCKED } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: {
    fallow: {
      dynamicallyLoaded: ["src/app/cloudflare-worker.ts", "src/app/typesafe-worker.ts"],
    },
    publish: { installSize: "13 MB" },
  },
  pack: await library({
    directory: import.meta.dirname,
    deps: { resolveDepSubpath: true },
    entry: {
      "typesafe-worker": "src/app/typesafe-worker.ts",
      "cloudflare-worker": "src/app/cloudflare-worker.ts",
    },
  }),
  test: {
    testTimeout: 120_000,
    include: ["src/**/*.test.ts"],
  },
  run: {
    tasks: {
      build: { command: "vp pack", cache: LOCKED },
      test: {
        command: "vp test run --exclude='src/**/*live.test.ts'",
        dependsOn: ["build"],
        cache: LOCKED,
      },
      "test:live": { command: "vp test run live.test", dependsOn: ["build"], cache: false },
    },
  },
});
