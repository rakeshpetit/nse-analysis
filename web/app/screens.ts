/** The Factors a Screen can rank by. */
export type RankingFactor = "sharpeReturn" | "averagedSharpeReturn" | "volatility" | "beta";

export interface Screen {
  slug: string;
  name: string;
  series: string[];
  /** Median Turnover 1y, in rupees. */
  minMedianTurnover: number;
  /** Absolute Return 1y, in percent. */
  minAbsoluteReturn?: number;
  aboveMa200?: boolean;
  minShareOf52wHigh?: number;
  maxCircuitHits?: number;
  /** Beta 1y. */
  maxBeta?: number;
  minMarketCapCr?: number;
  rankBy: RankingFactor;
  direction: "highestFirst" | "lowestFirst";
}

export const SHARPE_MOMENTUM: Screen = {
  slug: "sharpe-momentum",
  name: "Sharpe Based Momentum",
  series: ["EQ", "BE"],
  minMedianTurnover: 10_000_000,
  minAbsoluteReturn: 6.5,
  aboveMa200: true,
  minShareOf52wHigh: 0.75,
  rankBy: "sharpeReturn",
  direction: "highestFirst",
};

export const AVERAGED_SHARPE_MOMENTUM: Screen = {
  ...SHARPE_MOMENTUM,
  slug: "averaged-sharpe-momentum",
  name: "Averaged Sharpe Momentum",
  maxCircuitHits: 20,
  rankBy: "averagedSharpeReturn",
};

export const LOW_VOLATILITY: Screen = {
  slug: "low-volatility",
  name: "Low Volatility",
  series: ["EQ", "BE"],
  minMedianTurnover: 10_000_000,
  rankBy: "volatility",
  direction: "lowestFirst",
};

export const LOW_BETA: Screen = {
  slug: "low-beta",
  name: "Low Beta",
  series: ["EQ"],
  minMedianTurnover: 10_000_000,
  aboveMa200: true,
  rankBy: "beta",
  direction: "lowestFirst",
};

export const MODERATE_BETA_MOMENTUM: Screen = {
  ...AVERAGED_SHARPE_MOMENTUM,
  slug: "moderate-beta-momentum",
  name: "Moderate Beta Momentum",
  series: ["EQ"],
  maxBeta: 1.25,
  minMarketCapCr: 900,
};

export const SCREENS: Screen[] = [
  SHARPE_MOMENTUM,
  AVERAGED_SHARPE_MOMENTUM,
  LOW_VOLATILITY,
  LOW_BETA,
  MODERATE_BETA_MOMENTUM,
];

/** How many Securities of a Screen Result a page can show, the default first. */
export const SCREEN_SHOWN_COUNTS = [30, 50, 100];

export function parseShownCount(show: string | null): number | undefined {
  if (show === null) return SCREEN_SHOWN_COUNTS[0];
  return SCREEN_SHOWN_COUNTS.find((count) => String(count) === show);
}
