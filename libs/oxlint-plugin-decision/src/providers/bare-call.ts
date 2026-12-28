import { Config } from "effect";

import { credentialFrom } from "./credential.ts";
import type { DecisionProvider } from "./provider.ts";

/** @hime5 oxlint-plugin-decision.bare-call.setting */
interface BareCallSetting {
  readonly tokenEnv: string;
  readonly path: string;
}

export const bareCall =
  ({ tokenEnv, path }: BareCallSetting): DecisionProvider["call"] =>
  ({ endpoint }, model) =>
    credentialFrom(tokenEnv).pipe(
      Config.map((token) => ({
        url: `${endpoint}${path}`,
        model,
        token,
        headers: {},
        reply: "bare",
      })),
    );
