/** The rules that a Backtest and a Rebalance Plan share, so that a plan can't drift from what was tested. */

import type { OpeningTrade, RankedSecurity, RankingDay, SkipReason, Standing } from "./backtest";
import { calendarDaysBetween } from "./dates";

/** At a Rebalance, a Holding with no Daily Bar for more calendar days than this has stopped trading for good. */
const STOPPED_TRADING_DAYS = 30;

/** Of a share, so that floating-point noise doesn't trim a Holding that is exactly at the Trim Limit. */
const SHARE_ROUNDING = 1e-9;

export const hasStoppedTrading = (lastTradedOn: string, day: string) =>
  calendarDaysBetween(lastTradedOn, day) > STOPPED_TRADING_DAYS;

/** Every rule a Holding breaks, or null when it is kept. */
export function whySell({ rank, leftUniverse, brokenExitLimits }: Standing, exitRank: number | null): string | null {
  const reasons = [...brokenExitLimits];
  if (exitRank !== null) {
    if (rank === null) reasons.unshift("no value to rank by");
    else if (rank > exitRank) reasons.unshift(`rank ${rank}`);
  }
  if (leftUniverse) reasons.unshift("left the Universe");
  return reasons.length === 0 ? null : reasons.join(" · ");
}

export const largestHoldingValue = (totalValue: number, trimLimit: number | null) =>
  trimLimit === null ? Infinity : (totalValue * trimLimit) / 100;

/** `quantity` is what can be sold, which is less than `wanted` when that would take the last share. Null when it is within the limit. */
export function sharesToTrim(held: number, price: number, mostPerHolding: number): { wanted: number; quantity: number } | null {
  const excess = held - mostPerHolding / price;
  if (excess <= SHARE_ROUNDING) return null;
  const wanted = Math.ceil(excess - SHARE_ROUNDING);
  return { wanted, quantity: Math.min(wanted, Math.ceil(held) - 1) };
}

export interface Purchase {
  security: RankedSecurity;
  rank: number;
  price: number;
  quantity: number;
}

export interface PurchaseChoice {
  purchases: Purchase[];
  skipped: Record<SkipReason, string[]>;
  /** What each purchase may cost. */
  placeMoney: number;
}

/** The best ranked Securities for the empty places, each getting an equal part of the cash. */
export function choosePurchases({
  rankingDay: { ranking, pastExitLimit },
  trades,
  unavailable,
  emptyPlaces,
  cash,
  mostPerHolding,
}: {
  rankingDay: Pick<RankingDay, "ranking" | "pastExitLimit">;
  trades: Map<string, OpeningTrade>;
  /** Those held already, or just sold. */
  unavailable: Set<string>;
  emptyPlaces: number;
  cash: number;
  mostPerHolding: number;
}): PurchaseChoice {
  const placeMoney = Math.min(cash / emptyPlaces, mostPerHolding);
  const skipped: PurchaseChoice["skipped"] = { pastExitLimit: [], locked: [], notTraded: [], tooDear: [] };
  const purchases: Purchase[] = [];
  for (const [i, security] of ranking.entries()) {
    if (purchases.length === emptyPlaces) break;
    if (unavailable.has(security.securityId)) continue;
    const trading = trades.get(security.securityId);
    if (pastExitLimit.has(security.securityId)) skipped.pastExitLimit.push(security.symbol);
    else if (!trading) skipped.notTraded.push(security.symbol);
    else if (trading.locked === "above") skipped.locked.push(security.symbol);
    else {
      const quantity = Math.floor(placeMoney / trading.open);
      if (quantity === 0) skipped.tooDear.push(security.symbol);
      else purchases.push({ security, rank: i + 1, price: trading.open, quantity });
    }
  }
  return { purchases, skipped, placeMoney };
}
