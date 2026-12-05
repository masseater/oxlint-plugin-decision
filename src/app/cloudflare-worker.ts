import { snippetRequestsFor } from "#/entities/decision/index.ts";
import {
  workersAiEndpoint,
  sendWorkersAi,
  serveDecisions,
} from "#/features/serve-decisions/index.ts";

serveDecisions({
  endpoint: workersAiEndpoint,
  wires: snippetRequestsFor,
  send: sendWorkersAi,
});
