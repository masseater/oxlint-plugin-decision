import { transports } from "#/providers/index.ts";
import { serveDecisions } from "#/serve-decisions/index.ts";

serveDecisions(transports);
