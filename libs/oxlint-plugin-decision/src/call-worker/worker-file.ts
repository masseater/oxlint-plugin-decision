import { fileURLToPath } from "node:url";

export const workerFile = (): string =>
  fileURLToPath(import.meta.resolve("@r_masseater/oxlint-plugin-decision/worker"));
