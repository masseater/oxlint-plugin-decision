import { Context, Effect } from "effect";

import { serveDecisions } from "#/serve-decisions/index.ts";

Effect.runSyncWith(Context.empty())(serveDecisions);
