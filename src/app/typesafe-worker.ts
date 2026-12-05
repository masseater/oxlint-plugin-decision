import { fileRequestsFor } from "#/entities/decision/index.ts";
import {
  sendTypesafe,
  serveDecisions,
  typesafeEndpoint,
} from "#/features/serve-decisions/index.ts";

serveDecisions({
  endpoint: typesafeEndpoint,
  wires: fileRequestsFor,
  send: sendTypesafe,
});
