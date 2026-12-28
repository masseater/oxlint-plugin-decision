import { DateTime } from "effect";

export const nowMs = (): number => DateTime.toEpochMillis(DateTime.nowUnsafe());
