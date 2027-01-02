import type { Location } from "@oxlint/plugins";
import { Array as Arr, Effect, Function as Fn, Option, Record as Rec, Result, pipe } from "effect";

import type { Ask, NoAnswer } from "#/ask/index.ts";

import { lineAsk } from "./asks.ts";
import type { LineRanges } from "./asks.ts";
import type { Asking, Judged, Settled, SettledAsk, Violation } from "./judge-matches.ts";
import { EVERY_LINE, rangesWithin, locationOfLine, selectedRange } from "./location.ts";
import type { LineRange } from "./location.ts";
import type { Match } from "./match.ts";

/** @hime5 oxlint-plugin-decision.locate.spot */
interface Spot {
  readonly loc: Location;
  readonly noAnswer: Option.Option<NoAnswer>;
}

/** @hime5 oxlint-plugin-decision.locate.place */
export interface Place extends Spot {
  readonly asked: readonly SettledAsk[];
}

/** @hime5 oxlint-plugin-decision.locate.places */
type Places = ReadonlyMap<Judged, Place>;

/** @hime5 oxlint-plugin-decision.locate.search */
interface Search {
  readonly violation: Violation;
  readonly locationQuestion: Option.Option.Value<Match["rule"]["locationQuestion"]>;
  readonly within: LineRange;
  readonly asked: readonly SettledAsk[];
}

/** @hime5 oxlint-plugin-decision.locate.search-step */
interface SearchStep extends Search {
  readonly ranges: LineRanges;
  readonly ask: Ask;
}

/** @hime5 oxlint-plugin-decision.locate.found */
type Found = readonly [Judged, Place];

const beginning = (violation: Violation): Option.Option<Result.Result<Found, Search>> => {
  const { match } = violation;
  return match.rule.locationQuestion.pipe(
    Option.flatMap((locationQuestion) => {
      const [first, ...others] = rangesWithin(match.snippet, EVERY_LINE);
      return Option.fromUndefinedOr(first).pipe(
        Option.map((range): Result.Result<Found, Search> => {
          if (Arr.isReadonlyArrayEmpty(others)) {
            const loc = locationOfLine(match, range.start);
            return Result.succeed([violation, { loc, noAnswer: Option.none(), asked: [] }]);
          }
          return Result.fail({ violation, locationQuestion, within: EVERY_LINE, asked: [] });
        }),
      );
    }),
  );
};

const nextStep = (search: Search): SearchStep => {
  const { match } = search.violation;
  const ranges = rangesWithin(match.snippet, search.within);
  return { ...search, ranges, ask: lineAsk(match, search.locationQuestion, ranges) };
};

const askedOf = Effect.fn(function* askedOf(asking: Asking, steps: readonly SearchStep[]) {
  const byModel = Rec.values(Arr.groupBy(steps, ({ violation }) => violation.model.id));
  const answers = yield* asking.settle(
    pipe(
      byModel,
      Arr.map((same) => ({
        model: Arr.headNonEmpty(same).violation.model,
        asks: pipe(
          same,
          Arr.map(({ ask }) => ask),
        ),
      })),
    ),
  );
  return pipe(
    Arr.zip(byModel, answers),
    Arr.flatMap(([same, settled]) => Arr.zip(same, settled)),
  );
});

const spotAt = (
  loc: Location,
  noAnswer = Option.none<NoAnswer>(),
): Result.Result<Spot, LineRange> => Result.succeed({ loc, noAnswer });

const spotOf = (
  { violation: { match }, locationQuestion, ranges }: SearchStep,
  settled: Settled,
): Result.Result<Spot, LineRange> => {
  if (settled.kind !== "answered") {
    return spotAt(match.loc, Option.some(settled));
  }
  return Option.match(selectedRange(settled.answer, ranges, locationQuestion.cutoff), {
    onNone: () => spotAt(match.loc),
    onSome: (within) => {
      if (within.start === within.end) {
        return spotAt(locationOfLine(match, within.start));
      }
      return Result.fail(within);
    },
  });
};

const readLine = ([step, settled]: readonly [SearchStep, Settled]): Result.Result<
  Found,
  Search
> => {
  const { violation, locationQuestion, ask } = step;
  const asked = Arr.append(step.asked, { ask, settled });
  return spotOf(step, settled).pipe(
    Result.mapBoth({
      onSuccess: (spot): Found => [violation, { ...spot, asked }],
      onFailure: (within): Search => ({ violation, locationQuestion, within, asked }),
    }),
  );
};

const begunWith = (
  violations: readonly Violation[],
): readonly [readonly Found[], readonly Search[]] =>
  pipe(violations, Arr.map(beginning), Arr.getSomes, Arr.partition(Fn.identity));

export const placesOf: (asking: Asking, violations: readonly Violation[]) => Effect.Effect<Places> =
  Effect.fn(function* placesOf(asking, violations) {
    const [known, begun] = begunWith(violations);
    const places = new Map<Judged, Place>(known);
    let searches: readonly Search[] = begun;
    while (Arr.isReadonlyArrayNonEmpty(searches)) {
      const answered = yield* askedOf(asking, pipe(searches, Arr.map(nextStep)));
      const [found, narrowed] = Arr.partition(answered, readLine);
      for (const [judged, place] of found) {
        places.set(judged, place);
      }
      searches = narrowed;
    }
    return places;
  });
