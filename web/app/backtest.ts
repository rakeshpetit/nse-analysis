/** The rules are in issues/web: 0040-backtest-a-screen.md, 0047-sell-holdings-that-stopped-trading.md, 0053-optional-exit-rules.md and 0057-trim-oversized-holdings.md. */

import { formatDay } from "./format";

/** At a Rebalance, a Holding with no Daily Bar for more calendar days than this has stopped trading for good. */
const STOPPED_TRADING_DAYS = 30;

/** Of a share, so that floating-point noise doesn't trim a Holding that is exactly at the Trim Limit. */
const SHARE_ROUNDING = 1e-9;

export interface BacktestSettings {
  /** The first and last Trading Day of the Backtest. */
  startDay: string;
  endDay: string;
  stockCount: number;
  /** Null never sells on rank. */
  exitRank: number | null;
  /** Percent of the Backtest's value. Null never trims. */
  trimLimit: number | null;
  seed: number;
}

export interface RankedSecurity {
  securityId: string;
  symbol: string;
  name: string;
}

export interface OpeningTrade {
  /** Unadjusted. */
  open: number;
  /** Set on a Locked Day: which side of its previous close the Security is locked at. */
  locked: "above" | "below" | null;
}

export interface SecurityHistory {
  /** Unadjusted closes by Trading Day. */
  closes: Map<string, number>;
  /** Oldest first, without the ones that change nothing. */
  factors: { exDate: string; factor: number }[];
}

/** How a Holding measures up on a ranking day. */
export interface Standing {
  /** The place its Factor takes in the Screen Result, even when it isn't in it; null without a value to rank by. */
  rank: number | null;
  /** Why it isn't in the Screen Result; null when it is. */
  entryFailure: string | null;
  leftUniverse: boolean;
  /** Each Exit Limit it breaks, in words. */
  brokenExitLimits: string[];
}

export interface RankingDay {
  /** The Screen Result, in rank order. */
  ranking: RankedSecurity[];
  /** Those in the Screen Result that already break an Exit Limit. */
  pastExitLimit: Set<string>;
  /** By Security, for the Holdings that traded that day. */
  standings: Map<string, Standing>;
}

/** What a Backtest needs to know about one Screen's past. */
export interface BacktestMarket {
  rankingDay(day: string, heldIds: string[]): Promise<RankingDay>;
  /** Every Security that traded on a day. */
  openingTrades(day: string): Promise<Map<string, OpeningTrade>>;
  /** From a day after `from` for Adjustment Factors, and from `from` for closes. */
  histories(securityIds: string[], from: string, to: string): Promise<Map<string, SecurityHistory>>;
}

export interface Bought {
  symbol: string;
  name: string;
  day: string;
  rank: number;
  price: number;
  quantity: number;
  amount: number;
}

export interface Sold {
  symbol: string;
  name: string;
  day: string;
  rankWhenBought: number;
  /** Null when it had no value to rank by, or didn't trade on the ranking day. */
  rank: number | null;
  reason: string;
  boughtOn: string;
  boughtAt: number;
  /** What the shares sold were before any Corporate Action, so it leaves out those trimmed earlier. */
  boughtQuantity: number;
  price: number;
  quantity: number;
  gain: number;
  gainPct: number;
}

export interface Trimmed {
  symbol: string;
  name: string;
  day: string;
  /** Percent of the Backtest's value at that day's open. */
  shareBefore: number;
  shareAfter: number;
  boughtOn: string;
  boughtAt: number;
  price: number;
  quantity: number;
  amount: number;
  /** On the shares trimmed only. */
  gain: number;
  gainPct: number;
}

export interface Held {
  symbol: string;
  name: string;
  rank: number | null;
  boughtOn: string;
  boughtAt: number;
  quantity: number;
  value: number;
  /** Percent of the Backtest's value that day. */
  share: number;
  gainPct: number;
  saleWaiting: boolean;
  /** Why it couldn't be bought today; null when it passes the Screen. */
  entryFailure: string | null;
  /** The last Trading Day it traded on, when that is before the day shown. */
  lastTradedOn: string | null;
}

export type SkipReason = "pastExitLimit" | "locked" | "notTraded" | "tooDear";

export type BacktestNote =
  | { kind: "skipped"; day: string; reason: SkipReason; symbols: string[] }
  | { kind: "placesEmpty"; day: string; count: number }
  | { kind: "saleDelayed"; day: string; symbol: string; reason: "locked" | "notTraded" }
  | { kind: "saleCancelled"; day: string; symbol: string }
  | { kind: "aboveTrimLimit"; day: string; symbol: string; reason: "locked" | "notTraded" | "lastShare" }
  | { kind: "quantityChanged"; day: string; symbol: string; factor: number; from: number; to: number };

export interface BacktestMonth {
  /** The day of the month's Rebalance, or of the first purchase. */
  day: string;
  /** At the last close of the month or of the Backtest. */
  value: number;
  cash: number;
  returnPct: number;
  benchmarkReturnPct: number | null;
  sold: Sold[];
  trimmed: Trimmed[];
  bought: Bought[];
  /** Right after the trades on `day`, at that day's close. */
  held: Held[];
  notes: BacktestNote[];
}

export interface Backtest {
  days: string[];
  /** One per day, at its close. */
  values: number[];
  /** The seed invested in the Benchmark, one per day; null while its close is unknown. */
  benchmarkValues: (number | null)[];
  finalValue: number;
  returnPct: number;
  benchmarkReturnPct: number | null;
  worstFallPct: number;
  /** The highest share of the value any Holding had at a day's close; null when nothing was held. */
  largestHolding: { symbol: string; day: string; share: number } | null;
  tradeCount: number;
  /** Null when nothing was sold. */
  profitableSalesPct: number | null;
  /** Oldest first. */
  months: BacktestMonth[];
}

interface Holding extends RankedSecurity {
  rankWhenBought: number;
  rank: number | null;
  entryFailure: string | null;
  boughtOn: string;
  boughtAt: number;
  /** What Corporate Actions have multiplied its quantity by since it was bought. */
  quantityFactor: number;
  /** Of the shares still held. */
  cost: number;
  quantity: number;
  /** On the share basis of the day being processed. */
  lastClose: number;
  lastTradedOn: string;
  history: SecurityHistory;
  /** Why it is to be sold, until it can be. */
  saleReason: string | null;
}

const monthOf = (day: string) => day.slice(0, 7);
const calendarDaysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
const pctChange = (from: number, to: number) => (to / from - 1) * 100;

/**
 * `tradingDays` are consecutive, oldest first, from the one before `startDay` to `endDay` at
 * least; `benchmarkCloses` are by Trading Day.
 */
export async function runBacktest(
  market: BacktestMarket,
  settings: BacktestSettings,
  tradingDays: string[],
  benchmarkCloses: Map<string, number>,
): Promise<Backtest> {
  const { startDay, endDay, stockCount, exitRank, trimLimit, seed } = settings;
  const startIndex = tradingDays.indexOf(startDay);
  const endIndex = tradingDays.indexOf(endDay);
  if (startIndex < 1 || endIndex < startIndex) throw new Error(`No Backtest from ${startDay} to ${endDay}`);

  let cash = seed;
  let holdings: Holding[] = [];
  const months: BacktestMonth[] = [];
  const days = tradingDays.slice(startIndex, endIndex + 1);
  const values: number[] = [];
  const benchmarkValues: (number | null)[] = [];
  let largestHolding: Backtest["largestHolding"] = null;

  // The Benchmark has no opening price here, so it is bought at the close the first ranks use.
  const benchmarkStart = benchmarkCloses.get(tradingDays[startIndex - 1]!);
  let benchmarkValue: number | null = benchmarkStart === undefined ? null : seed;

  const worth = () => holdings.reduce((sum, h) => sum + h.quantity * h.lastClose, cash);

  for (const [i, day] of days.entries()) {
    const previousDay = tradingDays[startIndex + i - 1]!;
    const startsMonth = i === 0 || monthOf(day) !== monthOf(previousDay);
    if (startsMonth) {
      months.push({
        day, value: 0, cash: 0, returnPct: 0, benchmarkReturnPct: null, sold: [], trimmed: [], bought: [], held: [], notes: [],
      });
    }
    const month = months.at(-1)!;

    for (const holding of holdings) applyFactors(holding, previousDay, day, month.notes);

    if (startsMonth || holdings.some((h) => h.saleReason !== null)) await trade(day, previousDay, startsMonth, month);

    for (const holding of holdings) {
      const close = holding.history.closes.get(day);
      if (close === undefined) continue;
      holding.lastClose = close;
      holding.lastTradedOn = day;
    }

    const value = worth();
    values.push(value);
    for (const holding of holdings) {
      const share = shareOf(holding, value);
      if (share > (largestHolding?.share ?? 0)) largestHolding = { symbol: holding.symbol, day, share };
    }
    const benchmarkClose = benchmarkCloses.get(day);
    if (benchmarkStart !== undefined && benchmarkClose !== undefined) {
      benchmarkValue = (seed * benchmarkClose) / benchmarkStart;
    }
    benchmarkValues.push(benchmarkValue);
    month.value = value;
    month.cash = cash;
    if (startsMonth) month.held = holdings.map((h) => heldRow(h, day, value));
  }

  async function trade(day: string, previousDay: string, isRebalance: boolean, month: BacktestMonth) {
    const heldIds = holdings.map((h) => h.securityId);
    const [{ ranking, pastExitLimit, standings }, opening] = await Promise.all([
      market.rankingDay(previousDay, heldIds),
      market.openingTrades(day),
    ]);

    if (isRebalance) {
      for (const holding of holdings) {
        const standing = standings.get(holding.securityId);
        holding.rank = standing?.rank ?? null;
        holding.entryFailure = standing ? standing.entryFailure : "didn’t trade on the ranking day";
        // Nothing new to judge it on, so a sale already waiting still is.
        if (!standing) continue;
        const wasWaiting = holding.saleReason !== null;
        holding.saleReason = whySell(standing, exitRank);
        if (wasWaiting && holding.saleReason === null) {
          month.notes.push({ kind: "saleCancelled", day, symbol: holding.symbol });
        }
      }
    }

    const soldIds = new Set<string>();
    for (const holding of holdings) {
      const trading = opening.get(holding.securityId);
      const hasStopped =
        isRebalance && !trading && calendarDaysBetween(holding.lastTradedOn, day) > STOPPED_TRADING_DAYS;
      if (holding.saleReason === null && !hasStopped) continue;
      if (!hasStopped && (!trading || trading.locked === "below")) {
        if (isRebalance) {
          month.notes.push({
            kind: "saleDelayed", day, symbol: holding.symbol, reason: trading ? "locked" : "notTraded",
          });
        }
        continue;
      }
      const price = trading?.open ?? holding.lastClose;
      const proceeds = holding.quantity * price;
      cash += proceeds;
      soldIds.add(holding.securityId);
      month.sold.push({
        symbol: holding.symbol,
        name: holding.name,
        day,
        rankWhenBought: holding.rankWhenBought,
        rank: holding.rank,
        reason: hasStopped ? `stopped trading, last close ${formatDay(holding.lastTradedOn)}` : holding.saleReason!,
        boughtOn: holding.boughtOn,
        boughtAt: holding.boughtAt,
        boughtQuantity: holding.quantity / holding.quantityFactor,
        price,
        quantity: holding.quantity,
        gain: proceeds - holding.cost,
        gainPct: pctChange(holding.cost, proceeds),
      });
    }
    if (!isRebalance && soldIds.size === 0) return;
    holdings = holdings.filter((h) => !soldIds.has(h.securityId));

    const valueAtOpen = holdings.reduce(
      (sum, h) => sum + h.quantity * (opening.get(h.securityId)?.open ?? h.lastClose),
      cash,
    );
    const mostPerHolding = trimLimit === null ? Infinity : (valueAtOpen * trimLimit) / 100;
    if (isRebalance) trimHoldings(day, opening, valueAtOpen, mostPerHolding, month);

    const emptyPlaces = stockCount - holdings.length;
    if (emptyPlaces === 0) return;
    const placeMoney = Math.min(cash / emptyPlaces, mostPerHolding);
    const unavailable = new Set([...soldIds, ...holdings.map((h) => h.securityId)]);
    const skipped: Record<SkipReason, string[]> = { pastExitLimit: [], locked: [], notTraded: [], tooDear: [] };
    const purchases: { security: RankedSecurity; rank: number; price: number; quantity: number }[] = [];
    for (const [i, security] of ranking.entries()) {
      if (purchases.length === emptyPlaces) break;
      if (unavailable.has(security.securityId)) continue;
      const trading = opening.get(security.securityId);
      if (pastExitLimit.has(security.securityId)) skipped.pastExitLimit.push(security.symbol);
      else if (!trading) skipped.notTraded.push(security.symbol);
      else if (trading.locked === "above") skipped.locked.push(security.symbol);
      else {
        const quantity = Math.floor(placeMoney / trading.open);
        if (quantity === 0) skipped.tooDear.push(security.symbol);
        else purchases.push({ security, rank: i + 1, price: trading.open, quantity });
      }
    }

    const histories = await market.histories(purchases.map((p) => p.security.securityId), day, endDay);
    for (const { security, rank, price, quantity } of purchases) {
      const amount = price * quantity;
      cash -= amount;
      month.bought.push({ symbol: security.symbol, name: security.name, day, rank, price, quantity, amount });
      holdings.push({
        ...security,
        rankWhenBought: rank,
        rank,
        entryFailure: null,
        boughtOn: day,
        boughtAt: price,
        quantityFactor: 1,
        cost: amount,
        quantity,
        lastClose: price,
        lastTradedOn: day,
        history: histories.get(security.securityId) ?? { closes: new Map(), factors: [] },
        saleReason: null,
      });
    }

    for (const reason of ["pastExitLimit", "locked", "notTraded", "tooDear"] as const) {
      if (skipped[reason].length > 0) month.notes.push({ kind: "skipped", day, reason, symbols: skipped[reason] });
    }
    const stillEmpty = emptyPlaces - purchases.length;
    if (stillEmpty > 0) month.notes.push({ kind: "placesEmpty", day, count: stillEmpty });
  }

  function trimHoldings(
    day: string,
    opening: Map<string, OpeningTrade>,
    valueAtOpen: number,
    mostPerHolding: number,
    month: BacktestMonth,
  ) {
    for (const holding of holdings) {
      if (holding.saleReason !== null) continue;
      const trading = opening.get(holding.securityId);
      const price = trading?.open ?? holding.lastClose;
      const excess = holding.quantity - mostPerHolding / price;
      if (excess <= SHARE_ROUNDING) continue;
      const { symbol, name, boughtOn, boughtAt } = holding;
      if (!trading || trading.locked === "below") {
        month.notes.push({ kind: "aboveTrimLimit", day, symbol, reason: trading ? "locked" : "notTraded" });
        continue;
      }
      const wanted = Math.ceil(excess - SHARE_ROUNDING);
      const quantity = Math.min(wanted, Math.ceil(holding.quantity) - 1);
      if (quantity < wanted) month.notes.push({ kind: "aboveTrimLimit", day, symbol, reason: "lastShare" });
      if (quantity === 0) continue;

      const amount = quantity * price;
      const cost = (holding.cost * quantity) / holding.quantity;
      const shareBefore = (holding.quantity * price * 100) / valueAtOpen;
      holding.quantity -= quantity;
      holding.cost -= cost;
      cash += amount;
      month.trimmed.push({
        symbol,
        name,
        day,
        shareBefore,
        shareAfter: (holding.quantity * price * 100) / valueAtOpen,
        boughtOn,
        boughtAt,
        price,
        quantity,
        amount,
        gain: amount - cost,
        gainPct: pctChange(cost, amount),
      });
    }
  }

  let monthStart = seed;
  let benchmarkMonthStart = benchmarkStart === undefined ? null : seed;
  for (const [i, month] of months.entries()) {
    month.returnPct = pctChange(monthStart, month.value);
    monthStart = month.value;
    const nextDay = months[i + 1]?.day;
    const lastIndex = nextDay === undefined ? days.length - 1 : days.indexOf(nextDay) - 1;
    const benchmarkEnd = benchmarkValues[lastIndex] ?? null;
    if (benchmarkMonthStart !== null && benchmarkEnd !== null) {
      month.benchmarkReturnPct = pctChange(benchmarkMonthStart, benchmarkEnd);
    }
    benchmarkMonthStart = benchmarkEnd;
  }

  const sales = months.flatMap((m) => m.sold);
  const finalValue = values.at(-1)!;
  return {
    days,
    values,
    benchmarkValues,
    finalValue,
    returnPct: pctChange(seed, finalValue),
    benchmarkReturnPct: benchmarkValue === null ? null : pctChange(seed, benchmarkValue),
    worstFallPct: worstFall(seed, values),
    largestHolding,
    tradeCount: sales.length + months.reduce((sum, m) => sum + m.trimmed.length + m.bought.length, 0),
    profitableSalesPct: sales.length === 0 ? null : (sales.filter((s) => s.gain > 0).length * 100) / sales.length,
    months,
  };
}

/** Every rule a Holding breaks, or null when it is kept. */
function whySell({ rank, leftUniverse, brokenExitLimits }: Standing, exitRank: number | null): string | null {
  const reasons = [...brokenExitLimits];
  if (exitRank !== null) {
    if (rank === null) reasons.unshift("no value to rank by");
    else if (rank > exitRank) reasons.unshift(`rank ${rank}`);
  }
  if (leftUniverse) reasons.unshift("left the Universe");
  return reasons.length === 0 ? null : reasons.join(" · ");
}

function applyFactors(holding: Holding, previousDay: string, day: string, notes: BacktestNote[]) {
  for (const { exDate, factor } of holding.history.factors) {
    if (exDate <= previousDay || exDate > day) continue;
    const from = holding.quantity;
    holding.quantity *= factor;
    holding.quantityFactor *= factor;
    holding.lastClose /= factor;
    notes.push({ kind: "quantityChanged", day, symbol: holding.symbol, factor, from, to: holding.quantity });
  }
}

const shareOf = (holding: Holding, totalValue: number) => (holding.quantity * holding.lastClose * 100) / totalValue;

function heldRow(holding: Holding, day: string, totalValue: number): Held {
  const value = holding.quantity * holding.lastClose;
  return {
    symbol: holding.symbol,
    name: holding.name,
    rank: holding.rank,
    boughtOn: holding.boughtOn,
    boughtAt: holding.boughtAt,
    quantity: holding.quantity,
    value,
    share: shareOf(holding, totalValue),
    gainPct: pctChange(holding.cost, value),
    saleWaiting: holding.saleReason !== null,
    entryFailure: holding.entryFailure,
    lastTradedOn: holding.lastTradedOn < day ? holding.lastTradedOn : null,
  };
}

/** The largest drop from a peak, as a positive percentage. */
function worstFall(seed: number, values: number[]): number {
  let peak = seed;
  let worst = 0;
  for (const value of values) {
    peak = Math.max(peak, value);
    worst = Math.max(worst, ((peak - value) * 100) / peak);
  }
  return worst;
}

/** Gives the day the Holding bought on `boughtOn` was sold, or the Backtest's last day if it never was. */
export function heldUntil({ days, months }: Backtest): (symbol: string, boughtOn: string) => string {
  const sales = new Map(months.flatMap((m) => m.sold.map((s) => [`${s.symbol}:${s.boughtOn}`, s.day])));
  return (symbol, boughtOn) => sales.get(`${symbol}:${boughtOn}`) ?? days.at(-1)!;
}
