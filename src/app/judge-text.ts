import { judgeTextWith } from "#/features/judge-code/index.ts";

import { decisionProviders } from "./providers.ts";

export const judgeText = judgeTextWith(decisionProviders);
