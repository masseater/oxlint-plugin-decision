import type { Ask } from "#/ask/index.ts";

import { providerNamed } from "./decision-model.ts";
import type { Destination } from "./send-request.ts";
import type { Wire } from "./wire.ts";

export const wiresFor = <Asked extends Ask>(
  { provider, model }: Pick<Destination, "model" | "provider">,
  asks: readonly Asked[],
): readonly Wire<Asked>[] => {
  const { windowTokens, wires } = providerNamed(provider);
  return wires({ model, tokens: windowTokens(model) }, asks);
};
