/** @hime5 oxlint-plugin-decision.two-decimals.decimals */
const DECIMALS = 2;

export const twoDecimals = (value: number): string => value.toFixed(DECIMALS);
