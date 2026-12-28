import { Number as Num, Predicate, Schema } from "effect";

/** @hime5 oxlint-plugin-decision.cutoff.base */
const BASE_CUTOFF = 0.9;

/** @hime5 oxlint-plugin-decision.cutoff.lowest-offset */
const LOWEST_OFFSET = -0.4;

/** @hime5 oxlint-plugin-decision.cutoff.highest-offset */
const HIGHEST_OFFSET = 0.1;

/** @hime5 oxlint-plugin-decision.cutoff.decimals */
const CUTOFF_DECIMALS = 10;

/** @hime5 oxlint-plugin-decision.cutoff.offset */
export const CutoffOffset = Schema.Finite.check(
  Schema.isBetween(
    { minimum: LOWEST_OFFSET, maximum: HIGHEST_OFFSET },
    {
      message: `cutoffOffset must be between ${LOWEST_OFFSET} and ${HIGHEST_OFFSET}, which keeps the cutoff from ${BASE_CUTOFF} between 0.5 and 1`,
    },
  ),
);

export const cutoffOf = (offset: number | undefined): number => {
  if (Predicate.isUndefined(offset)) {
    return BASE_CUTOFF;
  }
  return Num.round(BASE_CUTOFF + offset, CUTOFF_DECIMALS);
};
