import { judgeTextWith } from "#/judge-code/index.ts";

import { decisionProviders } from "./providers.ts";

/** Asks a model to judge a piece of text against a decision rule, with the bundled providers. */
export const judgeText = judgeTextWith(decisionProviders);
