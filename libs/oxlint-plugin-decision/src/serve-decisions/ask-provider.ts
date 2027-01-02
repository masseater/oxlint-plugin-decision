import {
  Array as Arr,
  Boolean as Bool,
  Duration,
  Effect,
  MutableRef,
  Option,
  Random,
  pipe,
} from "effect";

import type { NoAnswer } from "#/ask/index.ts";
import { nowMs } from "#/now-ms.ts";
import { sendRequest } from "#/providers/index.ts";
import type { Troubles } from "#/troubles.ts";

import { InFlight } from "./in-flight.ts";
import type { SendServices } from "./in-flight.ts";
import { makeShutOutRests } from "./shut-out-rests.ts";
import type { Rest } from "./shut-out-rests.ts";

/** @hime5 oxlint-plugin-decision.ask-provider.network-retries */
const NETWORK_RETRIES = { most: 3, firstMs: 100, growth: 4 };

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

/** @hime5 oxlint-plugin-decision.ask-provider.started-request */
interface StartedRequest extends RequestToSend {
  readonly startedAt: number;
}

const backoffAfter = (retries: number): Effect.Effect<number> => {
  const grown = BACKOFF.firstMs * BACKOFF.growth ** retries;
  const wanted = Math.min(BACKOFF.longestMs, grown);
  return Effect.map(Random.nextBetween(BACKOFF.leastShare, BACKOFF.mostShare), (share) =>
    Math.round(share * wanted),
  );
};

const isNetwork = ({ cause: { kind } }: SendFailure): boolean => kind === "network";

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
  const { most, firstMs, growth } = NETWORK_RETRIES;
  const retries = pipe(earlier, Arr.countBy(isNetwork));
  return Effect.succeed(
    Option.liftPredicate(firstMs * growth ** retries, () => kind === "network" && retries < most),
  );
};

const isShutOut = ({ cause: { kind }, retryAfterMs }: SendFailure): boolean =>
  kind === "unauthorized" ||
  kind === "out-of-budget" ||
  (kind === "busy" && Option.isSome(retryAfterMs));

const modelAt = ({ endpoint, model }: Destination): string => `${endpoint} ${model}`;

const restAfter = (destination: Destination, failure: SendFailure): Effect.Effect<void> =>
  Effect.sync(() => {
    if (isShutOut(failure)) {
      const source = Bool.match(failure.cause.kind === "busy", {
        onTrue: () => modelAt(destination),
        onFalse: () => destination.endpoint,
      });
      rests.add(source, nowMs(), failure);
    }
  });

const restOf = (destination: Destination): Option.Option<Rest> => {
  const now = nowMs();
  return Option.orElse(rests.at(destination.endpoint, now), () =>
    rests.at(modelAt(destination), now),
  );
};

const unlessResting = <Value, Failure, Needs>(
  destination: Destination,
  sending: Effect.Effect<Value, Failure, Needs>,
): Effect.Effect<Value, Failure | Rest, Needs> =>
  Effect.suspend(() =>
    Option.match(restOf(destination), {
      onNone: (): Effect.Effect<Value, Failure | Rest, Needs> => sending,
      onSome: Effect.fail,
    }),
  );

const send = ({
  keep,
  request,
  bytes,
  ...destination
}: RequestToSend): Effect.Effect<DecisionResponse, Rest | SendFailure, Services> => {
  const sending = sendRequest(destination, request).pipe(Effect.tap(keep));
  return unlessResting(
    destination,
    InFlight.pipe(
      Effect.flatMap(({ start }) => unlessResting(destination, sending).pipe(start(bytes))),
    ),
  );
};

const isRest = (failure: Rest | SendFailure): failure is Rest => "until" in failure;

const outOfTime = (
  { deadline, startedAt }: StartedRequest,
  failure: SendFailure,
  waitMs: number,
): NoAnswer => {
  const { cause } = failure;
  if (isShutOut(failure) && waitMs >= deadline - startedAt) {
    return { kind: "failed", cause };
  }
  return { kind: "late", cause };
};

const nextWaitOf = Effect.fnUntraced(function* nextWaitOf(
  toSend: StartedRequest,
  failures: Failures,
  failure: SendFailure,
) {
  const { cause } = failure;
  const wait = yield* waitAfter(failure, MutableRef.get(failures));
  MutableRef.update(failures, Arr.append(failure));
  if (Option.isNone(wait)) {
    yield* restAfter(toSend, failure);
    return yield* Effect.fail<NoAnswer>({ kind: "failed", cause });
  }
  if (nowMs() + wait.value >= toSend.deadline) {
    yield* restAfter(toSend, failure);
    return yield* Effect.fail(outOfTime(toSend, failure, wait.value));
  }
  return wait.value;
});

const sendUntilAnswered = (
  toSend: StartedRequest,
  failures: Failures,
): Effect.Effect<DecisionResponse, NoAnswer, Services> => {
  const again = (failure: SendFailure): Effect.Effect<DecisionResponse, NoAnswer, Services> =>
    nextWaitOf(toSend, failures, failure).pipe(
      Effect.flatMap(Effect.sleep),
      Effect.andThen(sendUntilAnswered(toSend, failures)),
    );
  const afterRest = ({
    until,
    cause,
  }: Rest): Effect.Effect<DecisionResponse, NoAnswer, Services> => {
    if (cause.kind === "busy" && until < toSend.deadline) {
      return Effect.andThen(Effect.sleep(until - nowMs()), sendUntilAnswered(toSend, failures));
    }
    return Effect.fail<NoAnswer>({ kind: "failed", cause });
  };
  return send(toSend).pipe(
    Effect.matchEffect({
      onSuccess: Effect.succeed,
      onFailure: (failure) => {
        if (isRest(failure)) {
          return afterRest(failure);
        }
        return again(failure);
      },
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
    return sendUntilAnswered({ ...toSend, startedAt: now }, failures).pipe(
      Effect.timeoutOrElse({
        duration: toSend.deadline - now,
        orElse: () => failures.pipe(lateAfter, Effect.fail),
      }),
    );
  });
