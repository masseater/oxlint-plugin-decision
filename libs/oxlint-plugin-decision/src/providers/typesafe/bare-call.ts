import { Config } from "effect";

import { requestUrl } from "#/providers/base-url.ts";
import { credentialFrom } from "#/providers/credential.ts";
import type { DecisionProvider } from "#/providers/provider.ts";

/** @hime5 oxlint-plugin-decision.bare-call.setting */
interface BareCallSetting {
  readonly tokenEnv: string;
  readonly baseUrlEnv: string;
  readonly path: string;
}

export const bareCall =
  ({ tokenEnv, baseUrlEnv, path }: BareCallSetting): DecisionProvider["call"] =>
  ({ endpoint }, model) =>
    Config.all({
      token: credentialFrom(tokenEnv),
      url: requestUrl({ env: baseUrlEnv, url: `${endpoint}${path}` }),
    }).pipe(
      Config.map(({ token, url }) => ({ url, model, token, headers: {}, reply: { kind: "bare" } })),
    );
