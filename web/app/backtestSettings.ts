import type { BacktestSettings } from "./backtest";
import { formatDay } from "./format";

export const BACKTEST_PARAMS = ["start", "end", "stocks", "exitRank", "seed"] as const;
export type BacktestParam = (typeof BACKTEST_PARAMS)[number];

const DEFAULT_STOCK_COUNT = 20;
const MAX_STOCK_COUNT = 50;
const DEFAULT_EXIT_RANK = 50;
const DEFAULT_SEED = 2_000_000;

export interface ParsedBacktestSettings {
  /** What the form shows, valid or not. */
  entered: Record<BacktestParam, string>;
  /** Undefined when there are errors. */
  settings: BacktestSettings | undefined;
  errors: string[];
  /** The Trading Days a Backtest can start or end on, oldest first. */
  tradableDays: string[];
  /** Parameters repeating a default, which the URL leaves out. */
  redundantParams: BacktestParam[];
}

function isCalendarDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

const parseWhole = (text: string) => (/^\d+$/.test(text) ? Number(text) : undefined);

/**
 * `factorDays` are every Trading Day with Factors, oldest first. A Screen with a Market Cap limit
 * also gives the first day with Market Caps, since no Security passes its limit before that.
 * Null when too few days are left to trade on.
 */
export function parseBacktestSettings(
  searchParams: URLSearchParams,
  factorDays: string[],
  marketCapsFrom?: string,
): ParsedBacktestSettings | null {
  const rankingDays = marketCapsFrom === undefined ? factorDays : factorDays.filter((day) => day >= marketCapsFrom);
  if (rankingDays.length < 2) return null;
  // The first day can only be ranked on; trading starts the day after.
  const firstDay = rankingDays[1]!;
  const lastDay = factorDays.at(-1)!;
  const defaults: Record<BacktestParam, string> = {
    start: firstDay,
    end: lastDay,
    stocks: String(DEFAULT_STOCK_COUNT),
    exitRank: String(DEFAULT_EXIT_RANK),
    seed: String(DEFAULT_SEED),
  };
  const entered = { ...defaults };
  const redundantParams: BacktestParam[] = [];
  for (const param of BACKTEST_PARAMS) {
    const text = searchParams.get(param)?.trim();
    if (text === undefined) continue;
    if (text === "" || text === defaults[param]) redundantParams.push(param);
    else entered[param] = text;
  }

  const errors: string[] = [];
  const { start, end } = entered;
  if (!isCalendarDate(start)) {
    errors.push("The start date isn’t a date.");
  } else if (start < firstDay) {
    const reason =
      rankingDays.length < factorDays.length
        ? "this Screen has a Market Cap limit and there are no Market Caps before it"
        : "there are no ranks before it";
    errors.push(`The earliest start date is ${formatDay(firstDay)}, as ${reason}.`);
  } else if (start > lastDay) {
    errors.push(`The start date is after the latest Trading Day, ${formatDay(lastDay)}.`);
  }
  if (!isCalendarDate(end)) errors.push("The end date isn’t a date.");
  else if (errors.length === 0 && end < start) errors.push("The end date is before the start date.");

  const startDay = factorDays.find((day) => day >= start);
  const endDay = factorDays.filter((day) => day <= end).at(-1);
  if (errors.length === 0 && (startDay === undefined || endDay === undefined || endDay < startDay)) {
    errors.push("There is no Trading Day between the start and end dates.");
  }

  const stockCount = parseWhole(entered.stocks);
  const stockCountIsValid = stockCount !== undefined && stockCount >= 1 && stockCount <= MAX_STOCK_COUNT;
  if (!stockCountIsValid) errors.push(`The number of stocks must be a whole number from 1 to ${MAX_STOCK_COUNT}.`);
  const exitRank = parseWhole(entered.exitRank);
  if (exitRank === undefined) errors.push("The Exit Rank must be a whole number.");
  else if (stockCountIsValid && exitRank <= stockCount) {
    errors.push(
      `The Exit Rank must be higher than the number of stocks (${stockCount}). Otherwise a stock could be sold and be good enough to buy again at once.`,
    );
  }
  const seed = /^\d+(\.\d+)?$/.test(entered.seed) ? Number(entered.seed) : NaN;
  if (!(seed > 0 && Number.isFinite(seed))) errors.push("The seed must be an amount above zero.");

  const settings =
    errors.length === 0
      ? { startDay: startDay!, endDay: endDay!, stockCount: stockCount!, exitRank: exitRank!, seed }
      : undefined;
  return { entered, settings, errors, tradableDays: factorDays.filter((day) => day >= firstDay), redundantParams };
}
