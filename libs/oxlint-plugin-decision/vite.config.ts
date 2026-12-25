import { library } from "@r_masseater/msch/library";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: {
    fallow: {
      dynamicallyLoaded: [
        "src/providers/cloudflare/worker.ts",
        "src/providers/openrouter/worker.ts",
        "src/providers/typesafe/worker.ts",
      ],
    },
    oracles: true,
    publish: { installSize: "13 MB" },
  },
  pack: await library({
    directory: import.meta.dirname,
    deps: { resolveDepSubpath: true },
    entry: {
      "providers/cloudflare/worker": "src/providers/cloudflare/worker.ts",
      "providers/openrouter/worker": "src/providers/openrouter/worker.ts",
      "providers/typesafe/worker": "src/providers/typesafe/worker.ts",
    },
  }),
  test: {
    testTimeout: 120_000,
    include: ["src/**/*.test.ts"],
  },
  run: {
    tasks: {
      build: { command: "vp pack", cache: lockedCache() },
      test: {
        command: "vp test run --exclude='src/**/*live.boundary.test.ts'",
        dependsOn: ["build"],
        cache: lockedCache(),
      },
      "test:live": {
        command: "vp test run live.boundary.test",
        dependsOn: ["build"],
        cache: false,
      },
    },
  },
});
