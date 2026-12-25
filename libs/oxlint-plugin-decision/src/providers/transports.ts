import type { Transport } from "#/serve-decisions/index.ts";

import { cloudflareTransport } from "./cloudflare/index.ts";
import { openrouterTransport } from "./openrouter/index.ts";
import { typesafeTransport } from "./typesafe/index.ts";

/** @hime5 oxlint-plugin-decision.providers.transports */
export const transports: Readonly<Record<string, Transport>> = {
  cloudflare: cloudflareTransport,
  openrouter: openrouterTransport,
  typesafe: typesafeTransport,
};
