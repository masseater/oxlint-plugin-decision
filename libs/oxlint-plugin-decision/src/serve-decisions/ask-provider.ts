import { Array as Arr, Duration, Effect, MutableRef, Option, Random, pipe } from "effect";

import type { noAnswerReason } from "#/ask/index.ts";
import { nowMs } from "#/now-ms.ts";
import { sendRequest } from "#/providers/index.ts";

import { InFlight } from "./in-flight.ts";
import type { SendServices } from "./in-flight.ts";
import { makePauses } from "./pauses.ts";

/** @hime5 oxlint-plugin-decision.ask-provider.network-retry-ms */
const NETWORK_RETRY_MS = 100;

/** @hime5 oxlint-plugin-decision.ask-provider.backoff */
const BACKOFF = {
  firstMs: Duration.toMillis("500 millis"),
  longestMs: Duration.toMillis("5 seconds"),
  growth: 2,
  leastShare: 0.75,
  mostShare: 1,
};

/** @hime5 oxlint-plugin-decision.ask-provider.pauses */
const pauses = makePauses();

export type NoAnswer = Parameters<typeof noAnswerReason>[0];

/**
 * @hime5 oxlint-plugin-decision.ask-provider.services
 * @internal
 */
export type Services = InFlight | SendServices;

export type DecisionResponse = Effect.Success<ReturnType<typeof sendRequest>>;

type SendFailure = Effect.Error<ReturnType<typeof sendRequest>>;

type Destination = Parameters<typeof sendRequest>[0];

/**
 * @hime5 oxlint-plugin-decision.ask-provider.errand
 * @internal
 */
export interface Errand extends Destination {
  readonly deadline: number;
  readonly request: Parameters<typeof sendRequest>[1];
  readonly keep: (response: DecisionResponse) => Effect.Effect<void, never, SendServices>;
}

/** @hime5 oxlint-plugin-decision.ask-provider.failures */
type Failures = MutableRef.MutableRef<readonly SendFailure[]>;

const backoffAfter = (retries: number): Effect.Effect<number> => {
  const grown = BACKOFF.firstMs * BACKOFF.growth ** retries;
  const wanted = Math.min(BACKOFF.longestMs, grown);
  return Effect.map(Random.nextBetween(BACKOFF.leastShare, BACKOFF.mostShare), (share) =>
    Math.round(share * wanted),
  );
};

const ownWaitAfter = (
  { kind }: SendFailure["cause"],
  earlier: readonly SendFailure[],
): Effect.Effect<Option.Option<number>> => {
  if (kind === "busy") {
    return Effect.asSome(backoffAfter(earlier.length));
  }
  return Effect.succeed(
    Option.liftPredicate(
      NETWORK_RETRY_MS,
      () => kind === "network" && Arr.isReadonlyArrayEmpty(earlier),
    ),
  );
};

const waitAfter = (
  { cause, retryAfterMs }: SendFailure,
  earlier: readonly SendFailure[],
): Effect.Effect<Option.Option<number>> =>
  Option.match(retryAfterMs, {
    onNone: () => ownWaitAfter(cause, earlier),
    onSome: Effect.succeedSome,
  });

const isShutOut = ({ kind }: SendFailure["cause"]): boolean =>
  kind === "unauthorized" || kind === "out-of-budget";

const pauseAfter = (endpoint: string, failure: SendFailure): void => {
  if (isShutOut(failure.cause) || Option.isSome(failure.retryAfterMs)) {
    pauses.add(endpoint, nowMs(), failure);
  }
};

const send = ({
  keep,
  request,
  ...destination
}: Errand): Effect.Effect<DecisionResponse, SendFailure, Services> =>
  InFlight.pipe(
    Effect.flatMap(({ start }) => start(sendRequest(destination, request).pipe(Effect.tap(keep)))),
  );

const nextWaitOf = Effect.fnUntraced(function* nextWaitOf(
  { endpoint, deadline }: Errand,
  failures: Failures,
  failure: SendFailure,
) {
  const { cause } = failure;
  const wait = yield* waitAfter(failure, MutableRef.get(failures));
  MutableRef.update(failures, Arr.append(failure));
  if (Option.isNone(wait)) {
    pauseAfter(endpoint, failure);
    return yield* Effect.fail<NoAnswer>({ kind: "failed", cause });
  }
  if (nowMs() + wait.value >= deadline) {
    pauseAfter(endpoint, failure);
    return yield* Effect.fail<NoAnswer>({ kind: "late", cause });
  }
  return wait.value;
});

const sendUntilAnswered = (
  errand: Errand,
  failures: Failures,
): Effect.Effect<DecisionResponse, NoAnswer, Services> => {
  const again = (failure: SendFailure): Effect.Effect<DecisionResponse, NoAnswer, Services> =>
    nextWaitOf(errand, failures, failure).pipe(
      Effect.flatMap(Effect.sleep),
      Effect.andThen(sendUntilAnswered(errand, failures)),
    );
  return Effect.suspend(() =>
    Option.match(pauses.at(errand.endpoint, nowMs()), {
      onNone: () =>
        send(errand).pipe(Effect.matchEffect({ onFailure: again, onSuccess: Effect.succeed })),
      onSome: (cause) => Effect.fail<NoAnswer>({ kind: "resting", cause }),
    }),
  );
};

const lateAfter = (failures: Failures): NoAnswer => ({
  kind: "late",
  cause: pipe(
    MutableRef.get(failures),
    Arr.last,
    Option.match({
      onNone: (): NoAnswer["cause"] => ({ kind: "timeout" }),
      onSome: ({ cause }) => cause,
    }),
  ),
});

/** @internal */
export const askProvider = (errand: Errand): Effect.Effect<DecisionResponse, NoAnswer, Services> =>
  Effect.suspend(() => {
    const failures: Failures = MutableRef.make<readonly SendFailure[]>([]);
    const now = nowMs();
    if (now >= errand.deadline) {
      return failures.pipe(lateAfter, Effect.fail);
    }
    return sendUntilAnswered(errand, failures).pipe(
      Effect.timeoutOrElse({
        duration: errand.deadline - now,
        orElse: () => failures.pipe(lateAfter, Effect.fail),
      }),
    );
  });
