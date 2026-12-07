import { snippetRequestsFor } from "#/decision/index.ts";
import { workersAiEndpoint, sendWorkersAi, serveDecisions } from "#/serve-decisions/index.ts";

serveDecisions({
  endpoint: workersAiEndpoint,
  wires: snippetRequestsFor,
  send: sendWorkersAi,
});
