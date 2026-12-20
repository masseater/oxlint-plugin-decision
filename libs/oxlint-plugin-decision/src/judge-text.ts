import { judgeTextWith } from "#/judge-code/index.ts";

import { decisionProviders } from "./providers/index.ts";

export const judgeText = judgeTextWith(decisionProviders);
