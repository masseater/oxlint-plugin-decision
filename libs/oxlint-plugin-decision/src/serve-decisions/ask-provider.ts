import { Array as Arr, Duration, Effect, MutableRef, Option, Random, pipe } from "effect";

import type { NoAnswer } from "#/ask/index.ts";
import { nowMs } from "#/now-ms.ts";
import { sendRequest } from "#/providers/index.ts";
import type { Troubles } from "#/troubles.ts";

import { InFlight } from "./in-flight.ts";
import type { SendServices } from "./in-flight.ts";
import { makeShutOutRests } from "./shut-out-rests.ts";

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

/** @hime5 oxlint-plugin-decision.ask-provider.shut-out-rests */
const rests = makeShutOutRests();

/**
 * @hime5 oxlint-plugin-decision.ask-provider.services
 * @internal
 */
export type Services = InFlight | SendServices | Troubles;

export type DecisionResponse = Effect.Success<ReturnType<typeof sendRequest>>;

type SendFailure = Effect.Error<ReturnType<typeof sendRequest>>;

type Destination = Parameters<typeof sendRequest>[0];

/**
 * @hime5 oxlint-plugin-decision.ask-provider.request-to-send
 * @internal
 */
export interface RequestToSend extends Destination {
  readonly deadline: number;
  readonly request: Parameters<typeof sendRequest>[1];
  readonly bytes: number;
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

const waitAfter = (
  { cause: { kind }, retryAfterMs }: SendFailure,
  earlier: readonly SendFailure[],
): Effect.Effect<Option.Option<number>> => {
  if (kind === "busy") {
    return Effect.map(backoffAfter(earlier.length), (backoff) =>
      Option.some(
        Math.max(
          backoff,
          Option.getOrElse(retryAfterMs, () => backoff),
        ),
      ),
    );
  }
  return Effect.succeed(
    Option.liftPredicate(
      NETWORK_RETRY_MS,
      () => kind === "network" && Arr.isReadonlyArrayEmpty(earlier),
    ),
  );
};

const isShutOut = ({ cause: { kind }, retryAfterMs }: SendFailure): boolean =>
  kind === "unauthorized" ||
  kind === "out-of-budget" ||
  (kind === "busy" && Option.isSome(retryAfterMs));

const restAfter = (endpoint: string, failure: SendFailure): void => {
  if (isShutOut(failure)) {
    rests.add(endpoint, nowMs(), failure);
  }
};

const send = ({
  keep,
  request,
  bytes,
  ...destination
}: RequestToSend): Effect.Effect<DecisionResponse, SendFailure, Services> =>
  InFlight.pipe(
    Effect.flatMap(({ start }) =>
      sendRequest(destination, request).pipe(Effect.tap(keep), start(bytes)),
    ),
  );

const nextWaitOf = Effect.fnUntraced(function* nextWaitOf(
  { endpoint, deadline }: RequestToSend,
  failures: Failures,
  failure: SendFailure,
) {
  const { cause } = failure;
  const wait = yield* waitAfter(failure, MutableRef.get(failures));
  MutableRef.update(failures, Arr.append(failure));
  if (Option.isNone(wait)) {
    restAfter(endpoint, failure);
    return yield* Effect.fail<NoAnswer>({ kind: "failed", cause });
  }
  if (nowMs() + wait.value >= deadline) {
    restAfter(endpoint, failure);
    return yield* Effect.fail<NoAnswer>({ kind: "late", cause });
  }
  return wait.value;
});

const sendUntilAnswered = (
  toSend: RequestToSend,
  failures: Failures,
): Effect.Effect<DecisionResponse, NoAnswer, Services> => {
  const again = (failure: SendFailure): Effect.Effect<DecisionResponse, NoAnswer, Services> =>
    nextWaitOf(toSend, failures, failure).pipe(
      Effect.flatMap(Effect.sleep),
      Effect.andThen(sendUntilAnswered(toSend, failures)),
    );
  return Effect.suspend(() =>
    Option.match(rests.at(toSend.endpoint, nowMs()), {
      onNone: () =>
        send(toSend).pipe(Effect.matchEffect({ onFailure: again, onSuccess: Effect.succeed })),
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
export const askProvider = (
  toSend: RequestToSend,
): Effect.Effect<DecisionResponse, NoAnswer, Services> =>
  Effect.suspend(() => {
    const failures: Failures = MutableRef.make<readonly SendFailure[]>([]);
    const now = nowMs();
    if (now >= toSend.deadline) {
      return failures.pipe(lateAfter, Effect.fail);
    }
    return sendUntilAnswered(toSend, failures).pipe(
      Effect.timeoutOrElse({
        duration: toSend.deadline - now,
        orElse: () => failures.pipe(lateAfter, Effect.fail),
      }),
    );
  });
