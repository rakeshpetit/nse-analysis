import { monthsBefore } from "./dates";
import { tradeValuePaise } from "./money";
import {
  DAY_CHARGES,
  SEPARATE_CHARGES,
  cashChangePaise,
  splitDayCharges,
  totalPaise,
  workOutPortfolio,
  type EntryContent,
  type PickedSecurity,
} from "./portfolio";
import { solveXirrPct, type CashMove } from "./xirr";

export interface DatedClose {
  /** Trading Day, YYYY-MM-DD. */
  date: string;
  /** Unadjusted, in rupees. */
  close: number;
}

export interface PricedSecurity {
  /** Its current symbol. */
  symbol: string;
  name: string;
  lastClose: DatedClose | null;
}

export interface PortfolioMarket {
  /** The latest Trading Day with prices; null when there are none. */
  priceDate: string | null;
  /** By Security ID. */
  securities: Map<string, PricedSecurity>;
  /** The Benchmark's closes by Trading Day, none after `priceDate`. */
  benchmark: Map<string, number>;
}

interface SecurityOfToday {
  securityId: string;
  /** Its current symbol, or that of its last entry when the pipeline's database doesn't have it. */
  symbol: string;
  isInDatabase: boolean;
}

export interface PricedHolding extends SecurityOfToday {
  name: string;
  quantity: number;
  /** What the shares still held cost, with their part of the charges. */
  costPaise: number;
  lastClose: DatedClose | null;
  /** Whether the last close is from before the date of the prices. */
  isStale: boolean;
  /** Its cost when it has no close. */
  valuePaise: number;
  /** Null when it has no close. */
  gainPaise: number | null;
  gainPct: number | null;
  /** Of the whole Portfolio; null when that is worth nothing. */
  sharePct: number | null;
}

export interface Sale extends SecurityOfToday {
  date: string;
  quantity: number;
  priceTenThousandths: number;
  /** What the shares sold had cost, with their part of the charges. */
  costPaise: number;
  /** After the sale's part of the day's charges. */
  receivedPaise: number;
  gainPaise: number;
  gainPct: number;
}

export interface Returns {
  /** Null when it has no answer. */
  xirrPct: number | null;
  /** Profit as a percentage of all the money added; null once a year has passed, or when none was added. */
  plainPct: number | null;
}

export type BenchmarkComparison =
  | {
      kind: "invested";
      valuePaise: number;
      profitPaise: number;
      closeDate: string;
      /** Whether its last close is from before the date of the prices. */
      isStale: boolean;
      returns: Returns;
    }
  /** More was taken out on `date` than it would have been worth. */
  | { kind: "ranOut"; date: string }
  /** There is no close on or before `date`, when money moved. */
  | { kind: "noClose"; date: string };

export interface PortfolioPerformance {
  priceDate: string | null;
  /** The later of the prices and the last entry, which returns run to; null with neither. */
  asOf: string | null;
  cashPaise: number;
  /** Cash at the end of each date with an entry, oldest first. */
  cashByDate: Map<string, number>;
  /** Holdings and cash. */
  valuePaise: number;
  netPutInPaise: number;
  /** `realisedPaise + unrealisedPaise - separateChargesPaise`, exactly. */
  profitPaise: number;
  realisedPaise: number;
  unrealisedPaise: number;
  separateChargesPaise: number;
  /** Every type that was charged. */
  costs: { label: string; paise: number }[];
  totalCostsPaise: number;
  returns: Returns;
  /** Null when no money has been added or taken out. */
  benchmark: BenchmarkComparison | null;
  /** Largest first. */
  held: PricedHolding[];
  /** Newest first. */
  sold: Sale[];
}

export function tradedSecurityIds(contents: EntryContent[]): string[] {
  return [...new Set(contents.flatMap((c) => (c.kind === "trades" ? c.trades.map((t) => t.securityId) : [])))];
}

/** Null when no money has been added or taken out. */
export function firstCashDate(contents: EntryContent[]): string | null {
  return cashMoves(contents)[0]?.date ?? null;
}

export function portfolioPerformance(contents: EntryContent[], market: PortfolioMarket): PortfolioPerformance {
  const { cashPaise, cashByDate } = workOutPortfolio(contents);
  const { lots, sold } = matchSales(contents, market);
  const holdings = [...lots].flatMap(([securityId, { symbol, bought }]) =>
    bought.length === 0 ? [] : [priceHolding({ securityId, symbol }, bought, market)],
  );
  const valuePaise = cashPaise + sumOf(holdings, (h) => h.valuePaise);

  const moves = cashMoves(contents);
  const netPutInPaise = sumOf(moves, (m) => m.paiseIn);
  const addedPaise = sumOf(contents, (c) => (c.kind === "cash" && c.direction === "added" ? c.amountPaise : 0));
  const asOf = [...cashByDate.keys(), ...(market.priceDate ? [market.priceDate] : [])].sort().at(-1) ?? null;
  const returnsAt = (finalPaise: number) => returnsOf(moves, addedPaise, finalPaise, asOf);
  const costs = costsByType(contents);

  return {
    priceDate: market.priceDate,
    asOf,
    cashPaise,
    cashByDate,
    valuePaise,
    netPutInPaise,
    profitPaise: valuePaise - netPutInPaise,
    realisedPaise: sumOf(sold, (s) => s.gainPaise),
    unrealisedPaise: sumOf(holdings, (h) => h.gainPaise ?? 0),
    separateChargesPaise: sumOf(contents, (c) => (c.kind === "charge" ? c.amountPaise : 0)),
    costs,
    totalCostsPaise: sumOf(costs, (c) => c.paise),
    returns: returnsAt(valuePaise),
    benchmark: compareBenchmark(moves, market, returnsAt),
    held: holdings
      .map((h) => ({ ...h, sharePct: valuePaise > 0 ? (h.valuePaise / valuePaise) * 100 : null }))
      .sort((a, b) => b.valuePaise - a.valuePaise || a.symbol.localeCompare(b.symbol)),
    sold: sold.reverse(),
  };
}

function sumOf<T>(items: T[], value: (item: T) => number): number {
  return items.reduce((sum, item) => sum + value(item), 0);
}

/** Shares bought together and not sold yet. */
interface Lot {
  quantity: number;
  costPaise: number;
}

/** Every sale, oldest first, matched to the oldest shares held, and the lots left, oldest first. */
function matchSales(contents: EntryContent[], { securities }: PortfolioMarket) {
  const lots = new Map<string, { symbol: string; bought: Lot[] }>();
  const sold: Sale[] = [];
  const trades = contents
    .flatMap((content) => {
      if (content.kind !== "trades") return [];
      const split = splitDayCharges(content.trades, content.charges);
      return content.trades.map((trade, i) => ({ ...trade, date: content.date, chargesPaise: totalPaise(split[i]!) }));
    })
    // A contract note doesn't say which trades came first, so a day's purchases can cover its sales.
    .sort((a, b) => a.date.localeCompare(b.date) || a.side.localeCompare(b.side));

  for (const { date, side, securityId, symbol, quantity, priceTenThousandths, chargesPaise } of trades) {
    const tradePaise = tradeValuePaise(quantity, priceTenThousandths);
    const bought = lots.get(securityId)?.bought ?? [];
    lots.set(securityId, { symbol, bought });
    if (side === "buy") {
      bought.push({ quantity, costPaise: tradePaise + chargesPaise });
      continue;
    }
    const costPaise = takeOldest(bought, quantity);
    const receivedPaise = tradePaise - chargesPaise;
    sold.push({
      date,
      securityId,
      symbol: securities.get(securityId)?.symbol ?? symbol,
      isInDatabase: securities.has(securityId),
      quantity,
      priceTenThousandths,
      costPaise,
      receivedPaise,
      gainPaise: receivedPaise - costPaise,
      gainPct: (receivedPaise / costPaise - 1) * 100,
    });
  }
  return { lots, sold };
}

function takeOldest(bought: Lot[], quantity: number): number {
  let left = quantity;
  let costPaise = 0;
  while (left > 0) {
    const lot = bought[0];
    if (!lot) throw new Error("More shares were sold than held, which the Portfolio file refuses to save");
    const taken = Math.min(left, lot.quantity);
    const takenPaise = Math.round(lot.costPaise * (taken / lot.quantity));
    costPaise += takenPaise;
    left -= taken;
    // The rounding stays with the shares that are left, so no paisa is lost.
    if (taken === lot.quantity) bought.shift();
    else bought[0] = { quantity: lot.quantity - taken, costPaise: lot.costPaise - takenPaise };
  }
  return costPaise;
}

function priceHolding(
  { securityId, symbol }: PickedSecurity,
  bought: Lot[],
  { priceDate, securities }: PortfolioMarket,
): Omit<PricedHolding, "sharePct"> {
  const security = securities.get(securityId);
  const lastClose = security?.lastClose ?? null;
  const quantity = sumOf(bought, (lot) => lot.quantity);
  const costPaise = sumOf(bought, (lot) => lot.costPaise);
  const valuePaise = lastClose ? quantity * Math.round(lastClose.close * 100) : costPaise;
  const gainPaise = lastClose && valuePaise - costPaise;
  return {
    securityId,
    symbol: security?.symbol ?? symbol,
    name: security?.name ?? symbol,
    isInDatabase: security !== undefined,
    quantity,
    costPaise,
    lastClose,
    isStale: lastClose !== null && lastClose.date !== priceDate,
    valuePaise,
    gainPaise,
    gainPct: gainPaise === null ? null : (gainPaise / costPaise) * 100,
  };
}

function cashMoves(contents: EntryContent[]): CashMove[] {
  const byDate = new Map<string, number>();
  for (const content of contents) {
    if (content.kind !== "cash") continue;
    byDate.set(content.date, (byDate.get(content.date) ?? 0) + cashChangePaise(content));
  }
  return [...byDate].map(([date, paiseIn]) => ({ date, paiseIn })).sort((a, b) => a.date.localeCompare(b.date));
}

function returnsOf(moves: CashMove[], addedPaise: number, finalPaise: number, asOf: string | null): Returns {
  const first = moves[0];
  if (!first || asOf === null) return { xirrPct: null, plainPct: null };
  const isUnderAYear = first.date > monthsBefore(asOf, 12);
  const profitPaise = finalPaise - sumOf(moves, (m) => m.paiseIn);
  return {
    xirrPct: solveXirrPct(moves, { date: asOf, paise: finalPaise }),
    plainPct: isUnderAYear && addedPaise > 0 ? (profitPaise / addedPaise) * 100 : null,
  };
}

function costsByType(contents: EntryContent[]): { label: string; paise: number }[] {
  return [
    ...DAY_CHARGES.map(({ type, label }) => ({
      label,
      paise: sumOf(contents, (c) => (c.kind === "trades" ? (c.charges[type] ?? 0) : 0)),
    })),
    ...SEPARATE_CHARGES.map(({ type, label }) => ({
      label,
      paise: sumOf(contents, (c) => (c.kind === "charge" && c.chargeType === type ? c.amountPaise : 0)),
    })),
  ].filter(({ paise }) => paise > 0);
}

function compareBenchmark(
  moves: CashMove[],
  { benchmark, priceDate }: PortfolioMarket,
  returnsAt: (finalPaise: number) => Returns,
): BenchmarkComparison | null {
  if (moves.length === 0) return null;
  const newestFirst = [...benchmark].sort(([a], [b]) => b.localeCompare(a));
  let units = 0;
  for (const { date, paiseIn } of moves) {
    // Not the next close: there may be none yet, and the Portfolio is valued at past closes too.
    const close = newestFirst.find(([day]) => day <= date)?.[1];
    if (close === undefined) return { kind: "noClose", date };
    units += paiseIn / close;
    // Under a paisa is only rounding.
    if (units * close <= -1) return { kind: "ranOut", date };
  }
  const [closeDate, lastClose] = newestFirst[0]!;
  // Adding zero turns -0 into 0.
  const valuePaise = Math.round(units * lastClose) + 0;
  return {
    kind: "invested",
    valuePaise,
    profitPaise: valuePaise - sumOf(moves, (m) => m.paiseIn),
    closeDate,
    isStale: closeDate !== priceDate,
    returns: returnsAt(valuePaise),
  };
}
