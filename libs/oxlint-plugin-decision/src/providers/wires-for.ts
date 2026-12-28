import type { Ask } from "#/ask/index.ts";

import { providerNamed } from "./decision-model.ts";
import type { ProviderName } from "./decision-model.ts";
import type { Wire } from "./wire.ts";

/** @hime5 oxlint-plugin-decision.wires-for.asked-model */
interface AskedModel {
  readonly provider: ProviderName;
  readonly model: string;
}

export const wiresFor = <Asked extends Ask>(
  { provider, model }: AskedModel,
  asks: readonly Asked[],
): readonly Wire<Asked>[] => {
  const { windowTokens, wires } = providerNamed(provider);
  return wires({ model, tokens: windowTokens(model) }, asks);
};
