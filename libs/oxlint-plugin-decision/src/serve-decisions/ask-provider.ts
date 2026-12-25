import { reasonOf } from "@r_masseater/quinvaro";
import { Config, Effect, MutableRef, Option, Random } from "effect";

import { nowMs } from "#/decision/index.ts";
import type { WireRequest } from "#/decision/index.ts";

import { InFlight } from "./in-flight.ts";
import type { SendServices } from "./in-flight.ts";
import { makePauses } from "./pauses.ts";
import { failedBecause, tooLate } from "./send-failure.ts";
import type { SendFailure } from "./send-failure.ts";
import type { DecisionResponse } from "./system-one.ts";
import type { Route, Transport } from "./transport.ts";

/** @hime5 oxlint-plugin-decision.ask-provider.network-retry-ms */
const NETWORK_RETRY_MS = 100;

/** @hime5 oxlint-plugin-decision.ask-provider.first-backoff-ms */
const FIRST_BACKOFF_MS = 500;

/** @hime5 oxlint-plugin-decision.ask-provider.longest-backoff-ms */
const LONGEST_BACKOFF_MS = 5000;

/** @hime5 oxlint-plugin-decision.ask-provider.doubling */
const DOUBLING = 2;

/** @hime5 oxlint-plugin-decision.ask-provider.least-share */
const LEAST_SHARE = 0.75;

/** @hime5 oxlint-plugin-decision.ask-provider.whole */
const WHOLE = 1;

/** @hime5 oxlint-plugin-decision.ask-provider.first-try */
const FIRST_TRY = 0;

/** @hime5 oxlint-plugin-decision.ask-provider.no-time */
export const NO_TIME = 0;

/** @hime5 oxlint-plugin-decision.ask-provider.timed-out */
export const TIMED_OUT = "timeout";

/** @hime5 oxlint-plugin-decision.ask-provider.pauses */
const pauses = makePauses();

/**
 * @hime5 oxlint-plugin-decision.ask-provider.services
 * @internal
 */
export type Services = SendServices | InFlight;

/**
 * @hime5 oxlint-plugin-decision.ask-provider.errand
 * @internal
 */
export interface Errand extends Route {
  readonly transport: Transport;
  readonly deadline: number;
  readonly request: WireRequest;
  readonly keep: (response: DecisionResponse) => Effect.Effect<void, never, SendServices>;
}

/** @hime5 oxlint-plugin-decision.ask-provider.attempts */
interface Attempts {
  readonly tries: number;
  readonly last: MutableRef.MutableRef<SendFailure>;
}

/** @hime5 oxlint-plugin-decision.serve-decisions.ask-provider.response */
type Response = Effect.Effect<DecisionResponse, SendFailure, Services>;

const backoffAfter = (tries: number): Effect.Effect<number> =>
  Effect.map(Random.nextBetween(LEAST_SHARE, WHOLE), (share) =>
    Math.round(share * Math.min(LONGEST_BACKOFF_MS, FIRST_BACKOFF_MS * DOUBLING ** tries)),
  );

const waitAfter = (
  { kind, retryAfterMs }: SendFailure,
  tries: number,
): Effect.Effect<Option.Option<number>> => {
  if (Option.isSome(retryAfterMs)) {
    return Effect.succeed(retryAfterMs);
  }
  if (kind === "network" && tries === FIRST_TRY) {
    return Effect.succeedSome(NETWORK_RETRY_MS);
  }
  if (kind === "transient") {
    return Effect.asSome(backoffAfter(tries));
  }
  return Effect.succeedNone;
};

const pauseAfter = (endpoint: string, failure: SendFailure): Effect.Effect<void> =>
  Effect.sync(() => {
    if (failure.kind === "shut-out" || Option.isSome(failure.retryAfterMs)) {
      pauses.add(endpoint, nowMs(), failure);
    }
  });

const asFailure = (error: Config.ConfigError | SendFailure): SendFailure => {
  if (error instanceof Config.ConfigError) {
    return failedBecause(reasonOf(error));
  }
  return error;
};

const send = ({ transport, keep, request, ...route }: Errand): Response =>
  Effect.gen(function* start() {
    const inFlight = yield* InFlight;
    return yield* inFlight.start(
      transport.send(route, request).pipe(Effect.mapError(asFailure), Effect.tap(keep)),
    );
  });

const sendOnce = (errand: Errand): Response =>
  Effect.suspend(() =>
    Option.match(pauses.at(errand.endpoint, nowMs()), {
      onNone: () => send(errand),
      onSome: (failure) => Effect.fail({ ...failure, kind: "final", retryAfterMs: Option.none() }),
    }),
  );

const sendAgain = (errand: Errand, { tries, last }: Attempts): Response => {
  const again = Effect.fnUntraced(function* again(failure: SendFailure) {
    MutableRef.set(last, failure);
    const wait = yield* waitAfter(failure, tries);
    if (Option.isNone(wait)) {
      yield* pauseAfter(errand.endpoint, failure);
      return yield* Effect.fail(failure);
    }
    if (nowMs() + wait.value >= errand.deadline) {
      yield* pauseAfter(errand.endpoint, failure);
      return yield* Effect.fail(tooLate(failure));
    }
    yield* Effect.sleep(wait.value);
    return yield* sendAgain(errand, { tries: tries + WHOLE, last });
  });
  return sendOnce(errand).pipe(Effect.matchEffect({ onSuccess: Effect.succeed, onFailure: again }));
};

export const remainingMs = (deadline: number): number => Math.max(NO_TIME, deadline - nowMs());

/** @internal */
export const askProvider = (errand: Errand): Response =>
  Effect.suspend(() => {
    const timeMs = remainingMs(errand.deadline);
    const last = MutableRef.make(failedBecause(TIMED_OUT));
    if (timeMs === NO_TIME) {
      return last.pipe(MutableRef.get, tooLate, Effect.fail);
    }
    return sendAgain(errand, { tries: FIRST_TRY, last }).pipe(
      Effect.timeoutOrElse({
        duration: timeMs,
        orElse: () => last.pipe(MutableRef.get, tooLate, Effect.fail),
      }),
    );
  });
