import { Config } from "effect";

import type { DecisionProvider } from "./provider.ts";

/** @hime5 oxlint-plugin-decision.bare-call.setting */
interface BareCallSetting {
  readonly tokenEnv: string;
  readonly path: string;
}

export const bareCall =
  ({ tokenEnv, path }: BareCallSetting): DecisionProvider["call"] =>
  ({ endpoint }, model) =>
    Config.Redacted(tokenEnv).pipe(
      Config.map((token) => ({
        url: `${endpoint}${path}`,
        model,
        token,
        headers: {},
        reply: "bare",
      })),
    );
