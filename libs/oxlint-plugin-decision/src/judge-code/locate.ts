import type { Location } from "@oxlint/plugins";
import { Array as Arr, Option, Record as Rec, Result, pipe } from "effect";

import { lineAsk } from "./asks.ts";
import type { Ask, Candidates } from "./asks.ts";
import type { AskedAbout, Asking, Judged, NoAnswer, Settled, Violation } from "./judge-matches.ts";
import { EVERY_LINE, locationCandidates, locationOfLine, selectedRange } from "./location.ts";
import type { LineRange } from "./location.ts";
import type { Match } from "./match.ts";

/** @hime5 oxlint-plugin-decision.locate.spot */
interface Spot {
  readonly loc: Location;
  readonly failure: Option.Option<NoAnswer>;
}

/** @hime5 oxlint-plugin-decision.locate.place */
export interface Place extends Spot {
  readonly asked: readonly AskedAbout[];
}

/** @hime5 oxlint-plugin-decision.locate.places */
type Places = ReadonlyMap<Judged, Place>;

/** @hime5 oxlint-plugin-decision.locate.search */
interface Search {
  readonly violation: Violation;
  readonly location: Option.Option.Value<Match["location"]>;
  readonly within: LineRange;
  readonly asked: readonly AskedAbout[];
}

/** @hime5 oxlint-plugin-decision.locate.line-question */
interface LineQuestion extends Search {
  readonly candidates: Candidates;
  readonly ask: Ask;
}

/** @hime5 oxlint-plugin-decision.locate.found */
type Found = readonly [Judged, Place];

const searchFor = (violation: Violation): Option.Option<Search> =>
  violation.match.location.pipe(
    Option.map((location) => ({ violation, location, within: EVERY_LINE, asked: [] })),
  );

const lineQuestion = (search: Search): LineQuestion => {
  const { match } = search.violation;
  const candidates = locationCandidates(match.snippet, search.within);
  return { ...search, candidates, ask: lineAsk(match, search.location, candidates) };
};

const askedOf = (
  asking: Asking,
  questions: readonly LineQuestion[],
): readonly (readonly [LineQuestion, Settled])[] => {
  const byModel = Rec.values(Arr.groupBy(questions, ({ violation }) => violation.model.id));
  const answers = asking.settle(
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

const placeAt = (
  loc: Location,
  failure = Option.none<NoAnswer>(),
): Result.Result<Spot, LineRange> => Result.succeed({ loc, failure });

const spotOf = (
  { violation: { match }, location, candidates }: LineQuestion,
  settled: Settled,
): Result.Result<Spot, LineRange> => {
  if (settled.kind !== "answered") {
    return placeAt(match.loc, Option.some(settled));
  }
  return Option.match(selectedRange(settled.answer, candidates, location.cutoff), {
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
  const { violation, location, ask } = question;
  const asked = Arr.append(question.asked, { ask, settled });
  return spotOf(question, settled).pipe(
    Result.mapBoth({
      onSuccess: (spot): Found => [violation, { ...spot, asked }],
      onFailure: (within): Search => ({ violation, location, within, asked }),
    }),
  );
};

export const placesOf = (asking: Asking, violations: readonly Violation[]): Places => {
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
};
