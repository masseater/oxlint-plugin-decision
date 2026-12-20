import { Match } from "effect";

import { fileRequestsFor, snippetRequestsFor } from "#/decision/index.ts";
import type { DecisionRequest } from "#/decision/index.ts";
import { openrouterEndpoint, sendOpenrouter, serveDecisions } from "#/serve-decisions/index.ts";

/** @hime5 oxlint-plugin-decision.openrouter-worker.jev-model */
const JEV = /^~?typesafe\/jev-/u;

serveDecisions({
  endpoint: openrouterEndpoint,
  wires: (request: DecisionRequest) =>
    Match.value(request).pipe(
      Match.when(
        ({ model }) => JEV.test(model),
        (jev) => fileRequestsFor(jev),
      ),
      Match.orElse((other) => snippetRequestsFor(other)),
    ),
  send: sendOpenrouter,
});
