import { filtersOf, MA_FILTER_DAYS, parseLimit, type LimitParam, type MaFilterDays, type Screen } from "./screens";

/** What sells a Holding besides its rank. */
export interface ExitLimits {
  /** Sells a Holding that isn't above this moving average. */
  aboveMa?: MaFilterDays;
  limits: Partial<Record<LimitParam, number>>;
}

export const EXIT_ABOVE_MA_PARAM = "exitAboveMa";

/** An Exit Limit's URL parameter, e.g. `exitMaxBeta`. */
export type ExitLimitParam = `exit${Capitalize<LimitParam>}`;

export const exitParamOf = (param: LimitParam) => `exit${param[0]!.toUpperCase()}${param.slice(1)}` as ExitLimitParam;

export interface ParsedExitLimits {
  /** What the form shows, valid or not, without the empty ones. */
  entered: Record<string, string>;
  exitLimits: ExitLimits;
  errors: string[];
  /** Empty parameters, which the URL leaves out. */
  redundantParams: string[];
}

/** The Exit Limits in the URL, on any value the Screen's page can filter by. */
export function parseExitLimits(screen: Screen, searchParams: URLSearchParams): ParsedExitLimits {
  const parsed: ParsedExitLimits = { entered: {}, exitLimits: { limits: {} }, errors: [], redundantParams: [] };
  const { entered, exitLimits, errors, redundantParams } = parsed;

  const read = (param: string): string | undefined => {
    const text = searchParams.get(param)?.trim();
    if (text === "") redundantParams.push(param);
    else if (text !== undefined) entered[param] = text;
    return text || undefined;
  };

  const maText = read(EXIT_ABOVE_MA_PARAM);
  if (maText !== undefined) {
    exitLimits.aboveMa = MA_FILTER_DAYS.find((days) => String(days) === maText);
    if (exitLimits.aboveMa === undefined) errors.push("The exit moving average must be 50, 100 or 200 days.");
  }

  for (const { label, min, max } of filtersOf(screen)) {
    for (const { param } of [min, max]) {
      const text = read(exitParamOf(param));
      if (text === undefined) continue;
      const value = parseLimit(text);
      if (value === undefined) errors.push(`The Exit Limit on ${label} must be a number.`);
      else exitLimits.limits[param] = value;
    }
    const lowest = exitLimits.limits[min.param];
    const highest = exitLimits.limits[max.param];
    if (lowest !== undefined && highest !== undefined && lowest > highest) {
      errors.push(`The Exit Limit on ${label} has a min above its max, so every Holding would be sold.`);
    }
  }
  return parsed;
}
