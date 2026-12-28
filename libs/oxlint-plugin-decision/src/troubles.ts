import { Array as Arr, Context, Effect, Layer, Ref } from "effect";

export class Troubles extends Context.Service<
  Troubles,
  {
    readonly add: (trouble: string) => Effect.Effect<void>;
    readonly take: Effect.Effect<readonly string[]>;
  }
>()("@r_masseater/oxlint-plugin-decision/troubles") {}

/**
 * @hime5 oxlint-plugin-decision.troubles.troubles-layer
 * @internal
 */
export const troublesLayer = Layer.effect(
  Troubles,
  Ref.make<readonly string[]>([]).pipe(
    Effect.map((troubles) => ({
      add: (trouble): Effect.Effect<void> => Ref.update(troubles, Arr.append(trouble)),
      take: Ref.getAndSet(troubles, []),
    })),
  ),
);
