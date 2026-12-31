/** The rules are in issues/web/0064-portfolio-daily-nav.md. */

import { calendarDaysBetween, monthsBefore } from "./dates";
import { worstDrawdownPct } from "./drawdown";
import { cashChangePaise, entryPaidToBankPaise, inOrderOfEffect, type EntryContent } from "./portfolio";
import { holdingValuePaise, type DatedClose } from "./portfolioPerformance";
import { matchToOldestShares, type OwnedShares } from "./shareLots";
import { sumOf } from "./sum";

export const STARTING_NAV = 100;
const DAYS_IN_YEAR = 365; // As for XIRR, so that the two compare.

export interface NavMarket {
  /** Oldest first. */
  tradingDays: string[];
  /** Unadjusted, by Security ID, oldest first. */
  closes: Map<string, DatedClose[]>;
  /** The Benchmark's closes by Trading Day. */
  benchmark: Map<string, number>;
}

/** Consecutive Trading Days on which a Holding was valued without a close of the day. */
export interface OlderCloseUse {
  symbol: string;
  from: string;
  to: string;
  /** Null when it had none yet, and was counted at cost. */
  closeDate: string | null;
}

export interface PortfolioNav {
  /** The Trading Day money was first added. */
  startDay: string;
  /** Trading Days, oldest first, from the one before `startDay` where there is one. */
  days: string[];
  /** One per day, at its close. */
  navs: number[];
  /** The Benchmark from the same start, one per day; null on a day without a close. */
  benchmarkNavs: (number | null)[];
  latest: number;
  returnPct: number;
  /** Null until a year has passed. */
  yearlyReturnPct: number | null;
  benchmarkReturnPct: number | null;
  worstDrawdownPct: number;
  olderCloses: OlderCloseUse[];
  /** Profit on days when there was no money in the Portfolio for it to be a return on. */
  leftOutPaise: number;
  /** Whether an entry is dated after the last Trading Day. */
  hasLaterEntries: boolean;
}

/** Null until there are prices for a day on or after money was first added. */
export function portfolioNav(contents: EntryContent[], market: NavMarket): PortfolioNav | null {
  const { tradingDays, closes, benchmark } = market;
  const entries = inOrderOfEffect(contents.filter((c) => c.kind !== "dismissedAction"));
  const latestCloses = new Map<string, DatedClose>();
  const closesRead = new Map<string, number>();
  const olderCloses = new OlderCloseLog();

  let entriesRead = 0;
  let owned = new Map<string, OwnedShares>();
  let cashPaise = 0;
  let previousValuePaise = 0;
  let nav = STARTING_NAV;
  let leftOutPaise = 0;
  let startIndex: number | null = null;
  const navs: number[] = [];

  for (const [dayIndex, day] of tradingDays.entries()) {
    const firstUnread = entriesRead;
    while (entriesRead < entries.length && entries[entriesRead]!.date <= day) entriesRead++;
    if (entriesRead === 0) continue;
    const todays = entries.slice(firstUnread, entriesRead);
    if (todays.length > 0) owned = matchToOldestShares(entries.slice(0, entriesRead), COST_RULES).owned;
    cashPaise += sumOf(todays, cashChangePaise);

    let valuePaise = cashPaise;
    for (const [securityId, shares] of owned) {
      if (shares.lots.length === 0) continue;
      const history = closes.get(securityId) ?? [];
      let read = closesRead.get(securityId) ?? 0;
      while (read < history.length && history[read]!.date <= day) latestCloses.set(securityId, history[read++]!);
      closesRead.set(securityId, read);
      const close = latestCloses.get(securityId) ?? null;
      valuePaise += holdingValuePaise(shares, close);
      if (close?.date !== day) olderCloses.add(dayIndex, day, securityId, shares.symbol, close?.date ?? null);
    }

    // Money added counts from before the day's trades, and money taken out until after them.
    const openingPaise = previousValuePaise + sumOf(todays, addedPaise);
    const closingPaise = valuePaise + sumOf(todays, takenOutPaise);
    if (openingPaise > 0) startIndex ??= dayIndex;
    if (openingPaise > 0 && closingPaise > 0) nav *= closingPaise / openingPaise;
    else leftOutPaise += closingPaise - openingPaise;
    if (startIndex !== null) navs.push(nav);
    previousValuePaise = valuePaise;
  }
  if (startIndex === null) return null;

  const startDay = tradingDays[startIndex]!;
  if (startIndex > 0) navs.unshift(STARTING_NAV);
  const days = tradingDays.slice(Math.max(0, startIndex - 1));
  const lastDay = days.at(-1)!;
  const benchmarkStart = benchmark.get(days[0]!);
  const benchmarkNavs = days.map((day) => {
    const close = benchmark.get(day);
    return close === undefined || benchmarkStart === undefined ? null : (STARTING_NAV * close) / benchmarkStart;
  });
  const growth = nav / STARTING_NAV;
  const hasYearPassed = startDay <= monthsBefore(lastDay, 12);
  const latestBenchmarkNav = benchmarkNavs.at(-1)!;

  return {
    startDay,
    days,
    navs,
    benchmarkNavs,
    latest: nav,
    returnPct: (growth - 1) * 100,
    yearlyReturnPct: hasYearPassed
      ? (growth ** (DAYS_IN_YEAR / calendarDaysBetween(startDay, lastDay)) - 1) * 100
      : null,
    benchmarkReturnPct: latestBenchmarkNav === null ? null : (latestBenchmarkNav / STARTING_NAV - 1) * 100,
    worstDrawdownPct: worstDrawdownPct(STARTING_NAV, navs),
    olderCloses: olderCloses.uses,
    leftOutPaise,
    hasLaterEntries: entriesRead < entries.length,
  };
}

const COST_RULES = { isChargeCounted: () => true, bonusShares: "shareTheCost" } as const;

function addedPaise(content: EntryContent): number {
  return content.kind === "cash" && content.direction === "added" ? content.amountPaise : 0;
}

function takenOutPaise(content: EntryContent): number {
  const withdrawn = content.kind === "cash" && content.direction === "withdrawn" ? content.amountPaise : 0;
  return withdrawn + entryPaidToBankPaise(content);
}

class OlderCloseLog {
  /** In the order they began. */
  readonly uses: OlderCloseUse[] = [];
  private readonly latest = new Map<string, { use: OlderCloseUse; dayIndex: number }>();

  add(dayIndex: number, day: string, securityId: string, symbol: string, closeDate: string | null) {
    const last = this.latest.get(securityId);
    if (last && last.dayIndex === dayIndex - 1 && last.use.closeDate === closeDate) {
      last.use.to = day;
      last.dayIndex = dayIndex;
      return;
    }
    const use = { symbol, from: day, to: day, closeDate };
    this.uses.push(use);
    this.latest.set(securityId, { use, dayIndex });
  }
}
