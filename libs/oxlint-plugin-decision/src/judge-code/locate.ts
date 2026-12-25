import type { Location } from "@oxlint/plugins";
import { Array as Arr, Function as Fn, Option, Record as Rec, Result, pipe } from "effect";

import {
  EVERY_LINE,
  lineAsk,
  locates,
  locationCandidates,
  locationOfLine,
  selectedLocation,
} from "#/decision/index.ts";
import type { Ask, LineRange, LocatedMatch, Match, Settled } from "#/decision/index.ts";
import { settleAsks } from "#/settle-asks/index.ts";
import type { Asking } from "#/settle-asks/index.ts";

import type { AskedAbout, Judged, Violation } from "./judge-matches.ts";

/** @hime5 oxlint-plugin-decision.locate.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 oxlint-plugin-decision.locate.spot */
interface Spot {
  readonly loc: Location;
  readonly failure: Option.Option<string>;
}

/** @hime5 oxlint-plugin-decision.locate.place */
export interface Place extends Spot {
  readonly asked: readonly AskedAbout[];
}

/** @hime5 oxlint-plugin-decision.locate.places */
export type Places = ReadonlyMap<Judged, Place>;

/** @hime5 oxlint-plugin-decision.locate.search */
interface Search {
  readonly violation: Violation;
  readonly match: Match & LocatedMatch;
  readonly within: LineRange;
  readonly asked: readonly AskedAbout[];
}

/** @hime5 oxlint-plugin-decision.locate.line-question */
interface LineQuestion extends Search {
  readonly candidates: Readonly<Record<string, LineRange>>;
  readonly ask: Ask;
}

/** @hime5 oxlint-plugin-decision.locate.found */
type Found = readonly [Judged, Place];

const searchFor = (violation: Violation): Option.Option<Search> => {
  const { match } = violation;
  if (locates(match)) {
    return Option.some({ violation, match, within: EVERY_LINE, asked: [] });
  }
  return Option.none();
};

const lineQuestion = (search: Search): LineQuestion => {
  const candidates = locationCandidates(search.match.snippet, search.within);
  return { ...search, candidates, ask: lineAsk(search.match, candidates) };
};

const askedOf = (
  asking: Asking,
  questions: readonly LineQuestion[],
): readonly (readonly [LineQuestion, Settled])[] => {
  const byModel = Rec.values(Arr.groupBy(questions, ({ violation }) => violation.model.id));
  const answers = settleAsks(
    asking,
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
};

const placeAt = (loc: Location, failure = Option.none<string>()): Result.Result<Spot, LineRange> =>
  Result.succeed({ loc, failure });

const spotOf = (
  { match, candidates }: LineQuestion,
  settled: Settled,
): Result.Result<Spot, LineRange> => {
  if (!settled.ok) {
    return placeAt(match.loc, Option.some(settled.reason));
  }
  return Option.match(selectedLocation(settled.answer, candidates, match.rule.location.cutoff), {
    onNone: () => placeAt(match.loc),
    onSome: (within) => {
      if (within.start === within.end) {
        return placeAt(locationOfLine(match.snippet, within.start));
      }
      return Result.fail(within);
    },
  });
};

const readLine = ([question, settled]: readonly [LineQuestion, Settled]): Result.Result<
  Found,
  Search
> => {
  const { violation, match, ask } = question;
  const asked = Arr.append(question.asked, { ask, settled });
  return spotOf(question, settled).pipe(
    Result.mapBoth({
      onSuccess: (spot): Found => [violation, { ...spot, asked }],
      onFailure: (within): Search => ({ violation, match, within, asked }),
    }),
  );
};

export const placesOf: {
  (violations: readonly Violation[]): (asking: Asking) => Places;
  (asking: Asking, violations: readonly Violation[]): Places;
} = Fn.dual(DATA_FIRST_ARITY, (asking: Asking, violations: readonly Violation[]): Places => {
  const places = new Map<Judged, Place>();
  let searches: readonly Search[] = pipe(violations, Arr.map(searchFor), Arr.getSomes);
  while (Arr.isReadonlyArrayNonEmpty(searches)) {
    const questions = pipe(searches, Arr.map(lineQuestion));
    const [found, wider] = Arr.partition(askedOf(asking, questions), readLine);
    for (const [judged, place] of found) {
      places.set(judged, place);
    }
    searches = wider;
  }
  return places;
});
