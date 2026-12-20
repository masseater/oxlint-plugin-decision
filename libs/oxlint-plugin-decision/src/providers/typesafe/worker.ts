import { fileRequestsFor } from "#/decision/index.ts";
import { sendTypesafe, serveDecisions, typesafeEndpoint } from "#/serve-decisions/index.ts";

serveDecisions({
  endpoint: typesafeEndpoint,
  wires: fileRequestsFor,
  send: sendTypesafe,
});
