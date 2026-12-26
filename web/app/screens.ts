/** The Factors a Screen can rank by. */
export type RankingFactor = "sharpeReturn" | "averagedSharpeReturn" | "volatility" | "beta";

/** The values a Screen Result can be limited by, with their form labels. */
const FILTER_LABELS = {
  marketCapCr: "Market Cap (₹ Cr)",
  absoluteReturn: "Absolute Return 1y (%)",
  averagedSharpeReturn: "Averaged Sharpe Return",
  sharpeReturn: "Sharpe Return 1y",
  beta: "Beta",
  volatility: "Volatility 1y (%)",
  positiveDays: "Positive Days 1y (%)",
  circuitHits: "Circuit Hits 1y",
  medianTurnoverCr: "Median Turnover 1y (₹ Cr)",
  below52wHigh: "Distance from 52-week High (%)",
};

export type FilteredValue = keyof typeof FILTER_LABELS;

/** In months, the default first. */
export const RANKING_WINDOWS = [12, 9, 6] as const;

export type RankingWindow = (typeof RANKING_WINDOWS)[number];

export const RANKING_WINDOW_PARAM = "rankingWindow";

export const shortWindowName = (window: RankingWindow) => (window === 12 ? "1y" : `${window}m`);

/** The filters that cover a Screen's Ranking Window, where it has one. */
const RANKING_WINDOW_LABELS: Partial<Record<FilteredValue, (windowName: string) => string>> = {
  sharpeReturn: (windowName) => `Sharpe Return ${windowName}`,
  beta: (windowName) => `Beta ${windowName}`,
  volatility: (windowName) => `Volatility ${windowName} (%)`,
};

/** A limit's URL parameter (ADR 0006), e.g. `maxBeta`. */
export type LimitParam = `${"min" | "max"}${Capitalize<FilteredValue>}`;

/** The moving averages, in days, a Screen can require a close above. */
export const MA_FILTER_DAYS = [200, 100, 50] as const;

export type MaFilterDays = (typeof MA_FILTER_DAYS)[number];

export const ABOVE_MA_PARAM = "aboveMa";

export type ScreenParam = LimitParam | typeof ABOVE_MA_PARAM | typeof RANKING_WINDOW_PARAM;

export interface Screen {
  slug: string;
  name: string;
  series: string[];
  aboveMa?: MaFilterDays;
  /** Inclusive, in the units of the filter labels. */
  limits: Partial<Record<LimitParam, number>>;
  rankBy: RankingFactor;
  /** Absent when `rankBy` spans several windows, so the page offers no choice. */
  rankingWindow?: RankingWindow;
  direction: "highestFirst" | "lowestFirst";
}

export const hasMarketCapLimit = ({ limits }: Screen) =>
  limits.minMarketCapCr !== undefined || limits.maxMarketCapCr !== undefined;

export const SHARPE_MOMENTUM: Screen = {
  slug: "sharpe-momentum",
  name: "Sharpe Based Momentum",
  series: ["EQ", "BE"],
  aboveMa: 200,
  limits: { minMedianTurnoverCr: 1, minAbsoluteReturn: 6.5, maxBelow52wHigh: 25 },
  rankBy: "sharpeReturn",
  rankingWindow: 12,
  direction: "highestFirst",
};

export const AVERAGED_SHARPE_MOMENTUM: Screen = {
  ...SHARPE_MOMENTUM,
  slug: "averaged-sharpe-momentum",
  name: "Averaged Sharpe Momentum",
  limits: { ...SHARPE_MOMENTUM.limits, maxCircuitHits: 20 },
  rankBy: "averagedSharpeReturn",
  rankingWindow: undefined,
};

export const LOW_VOLATILITY: Screen = {
  slug: "low-volatility",
  name: "Low Volatility",
  series: ["EQ", "BE"],
  limits: { minMedianTurnoverCr: 1 },
  rankBy: "volatility",
  rankingWindow: 12,
  direction: "lowestFirst",
};

export const LOW_BETA: Screen = {
  slug: "low-beta",
  name: "Low Beta",
  series: ["EQ"],
  aboveMa: 200,
  limits: { minMedianTurnoverCr: 1 },
  rankBy: "beta",
  rankingWindow: 12,
  direction: "lowestFirst",
};

export const MODERATE_BETA_MOMENTUM: Screen = {
  ...AVERAGED_SHARPE_MOMENTUM,
  slug: "moderate-beta-momentum",
  name: "Moderate Beta Momentum",
  series: ["EQ"],
  limits: { ...AVERAGED_SHARPE_MOMENTUM.limits, maxBeta: 1.25, minMarketCapCr: 900 },
  rankBy: "averagedSharpeReturn",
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

export interface Limit {
  param: LimitParam;
  value: number | undefined;
}

export interface Filter {
  key: FilteredValue;
  label: string;
  /** What the value covers. */
  covers: "rankingWindow" | "year" | "day";
  min: Limit;
  max: Limit;
}

export function showsAveragedSharpe(screen: Screen): boolean {
  return screen.rankBy === "averagedSharpeReturn";
}

/** Every filter a Screen's page offers, whether or not the Screen limits it. */
export function filtersOf(screen: Screen): Filter[] {
  const keys = (Object.keys(FILTER_LABELS) as FilteredValue[]).filter(
    (key) => key !== "averagedSharpeReturn" || showsAveragedSharpe(screen),
  );
  return keys.map((key) => {
    const limit = (bound: "min" | "max"): Limit => {
      const param = `${bound}${key[0]!.toUpperCase()}${key.slice(1)}` as LimitParam;
      return { param, value: screen.limits[param] };
    };
    const windowLabel = screen.rankingWindow && RANKING_WINDOW_LABELS[key]?.(shortWindowName(screen.rankingWindow));
    return {
      key,
      label: windowLabel ?? FILTER_LABELS[key],
      covers: windowLabel ? "rankingWindow" : key === "marketCapCr" ? "day" : "year",
      min: limit("min"),
      max: limit("max"),
    };
  });
}

/** `missing` is a Security that breaks no limit but has no value for one. */
export function checkLimits(screen: Screen, values: Record<FilteredValue, number | null>): "passes" | "fails" | "missing" {
  let outcome: "passes" | "missing" = "passes";
  for (const { key, min, max } of filtersOf(screen)) {
    if (min.value === undefined && max.value === undefined) continue;
    const value = values[key];
    if (value === null) outcome = "missing";
    else if (value < (min.value ?? -Infinity) || value > (max.value ?? Infinity)) return "fails";
  }
  return outcome;
}

function describeBreak({ label, min, max }: Filter, value: number): string | undefined {
  if (min.value !== undefined && value < min.value) return `${label} ${Number(value.toFixed(2))}, min ${min.value}`;
  if (max.value !== undefined && value > max.value) return `${label} ${Number(value.toFixed(2))}, max ${max.value}`;
  return undefined;
}

/** The first limit these values break, or have no value for, in words; undefined when there is none. */
export function describeFailedLimit(screen: Screen, values: Record<FilteredValue, number | null>): string | undefined {
  for (const filter of filtersOf(screen)) {
    if (filter.min.value === undefined && filter.max.value === undefined) continue;
    const value = values[filter.key];
    const failure = value === null ? `no ${filter.label}` : describeBreak(filter, value);
    if (failure !== undefined) return failure;
  }
  return undefined;
}

/** Every limit these values break, in words. Having no value breaks none. */
export function describeBrokenLimits(screen: Screen, values: Record<FilteredValue, number | null>): string[] {
  return filtersOf(screen).flatMap((filter) => {
    const value = values[filter.key];
    return value === null ? [] : (describeBreak(filter, value) ?? []);
  });
}

const DECIMAL_NUMBER = /^-?(\d+|\d*\.\d+)(e[+-]?\d+)?$/i;

export function parseLimit(text: string): number | undefined {
  if (!DECIMAL_NUMBER.test(text)) return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
}

export interface AdjustedScreen {
  screen: Screen;
  isChanged: boolean;
  /** Parameters repeating what the Screen already does, which its URL leaves out. */
  redundantParams: ScreenParam[];
}

/**
 * A Screen with the filters and Ranking Window in the URL, where an empty filter removes the Screen's
 * own; undefined when one of them isn't a value it can take.
 */
export function applyLimitParams(screen: Screen, searchParams: URLSearchParams): AdjustedScreen | undefined {
  const limits = { ...screen.limits };
  const redundantParams: ScreenParam[] = [];
  let isChanged = false;
  let { aboveMa, rankingWindow } = screen;
  const windowText = searchParams.get(RANKING_WINDOW_PARAM);
  if (rankingWindow !== undefined && windowText !== null) {
    const chosen = RANKING_WINDOWS.find((months) => String(months) === windowText);
    if (chosen === undefined) return undefined;
    if (chosen === rankingWindow) redundantParams.push(RANKING_WINDOW_PARAM);
    else {
      rankingWindow = chosen;
      isChanged = true;
    }
  }
  const maText = searchParams.get(ABOVE_MA_PARAM);
  if (maText !== null) {
    const days = MA_FILTER_DAYS.find((d) => String(d) === maText);
    if (days === undefined && maText !== "") return undefined;
    if (days === screen.aboveMa) redundantParams.push(ABOVE_MA_PARAM);
    else {
      aboveMa = days;
      isChanged = true;
    }
  }
  for (const { param, value: ownValue } of filtersOf(screen).flatMap((f) => [f.min, f.max])) {
    const text = searchParams.get(param);
    if (text === null) continue;
    let value: number | undefined;
    if (text !== "") {
      value = parseLimit(text);
      if (value === undefined) return undefined;
    }
    if (value === ownValue) {
      redundantParams.push(param);
      continue;
    }
    if (value === undefined) delete limits[param];
    else limits[param] = value;
    isChanged = true;
  }
  return { screen: { ...screen, aboveMa, rankingWindow, limits }, isChanged, redundantParams };
}

/** Only the filters and Ranking Window among a page's parameters, for a link to another page about the same Screen. */
export function changedFilterParams(screen: Screen, searchParams: URLSearchParams): URLSearchParams {
  const params = [
    ...(screen.rankingWindow === undefined ? [] : [RANKING_WINDOW_PARAM]),
    ABOVE_MA_PARAM,
    ...filtersOf(screen).flatMap(({ min, max }) => [min.param, max.param]),
  ];
  return new URLSearchParams(
    params.flatMap((param) => {
      const value = searchParams.get(param);
      return value === null ? [] : [[param, value]];
    }),
  );
}
