import { monthsBefore } from "./dates";
import {
  DAY_CHARGES,
  SEPARATE_CHARGES,
  cashChangePaise,
  entryPaidToBankPaise,
  workOutPortfolio,
  type EntryContent,
  type OutdatedAction,
} from "./portfolio";
import { matchToOldestShares, type OwnedShares } from "./shareLots";
import { sumOf } from "./sum";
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
  /** Whether the number of shares has changed since the last close, which the value allows for. */
  isCloseBeforeShareChange: boolean;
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
  /** `realisedPaise + unrealisedPaise + paidToBankPaise - separateChargesPaise`, exactly. */
  profitPaise: number;
  realisedPaise: number;
  unrealisedPaise: number;
  separateChargesPaise: number;
  /** Dividends, and cash for fractions of a share. It is in no other amount but the profit. */
  paidToBankPaise: number;
  /** Oldest first. */
  outdatedActions: OutdatedAction[];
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

export function ownedSecurityIds(contents: EntryContent[]): string[] {
  const ids = contents.flatMap((c) => {
    if (c.kind === "trades") return c.trades.map((t) => t.securityId);
    return c.kind === "demerger" ? [c.received.securityId] : [];
  });
  return [...new Set(ids)];
}

/** Null when no money has been added or taken out. */
export function firstCashDate(contents: EntryContent[]): string | null {
  return cashMoves(contents)[0]?.date ?? null;
}

export function portfolioPerformance(contents: EntryContent[], market: PortfolioMarket): PortfolioPerformance {
  const { cashPaise, cashByDate, outdatedActions } = workOutPortfolio(contents);
  const { owned, sold } = profitOfSales(contents, market);
  const holdings = [...owned].flatMap(([securityId, shares]) =>
    shares.lots.length === 0 ? [] : [priceHolding(securityId, shares, market)],
  );
  const valuePaise = cashPaise + sumOf(holdings, (h) => h.valuePaise);

  const moves = cashMoves(contents);
  const netPutInPaise = sumOf(moves, (m) => m.paiseIn);
  const addedPaise = sumOf(contents, (c) => (c.kind === "cash" && c.direction === "added" ? c.amountPaise : 0));
  const asOf = [...cashByDate.keys(), ...(market.priceDate ? [market.priceDate] : [])].sort().at(-1) ?? null;
  const paidToBankPaise = sumOf(contents, entryPaidToBankPaise);
  const costs = costsByType(contents);

  return {
    priceDate: market.priceDate,
    asOf,
    cashPaise,
    cashByDate,
    valuePaise,
    netPutInPaise,
    profitPaise: valuePaise - netPutInPaise + paidToBankPaise,
    realisedPaise: sumOf(sold, (s) => s.gainPaise),
    unrealisedPaise: sumOf(holdings, (h) => h.gainPaise ?? 0),
    separateChargesPaise: sumOf(contents, (c) => (c.kind === "charge" ? c.amountPaise : 0)),
    paidToBankPaise,
    outdatedActions,
    costs,
    totalCostsPaise: sumOf(costs, (c) => c.paise),
    returns: returnsOf(movesByDate(contents, (c) => ownerCashPaise(c) - entryPaidToBankPaise(c)), addedPaise, valuePaise, asOf),
    benchmark: compareBenchmark(moves, market, (finalPaise) => returnsOf(moves, addedPaise, finalPaise, asOf)),
    held: holdings
      .map((h) => ({ ...h, sharePct: valuePaise > 0 ? (h.valuePaise / valuePaise) * 100 : null }))
      .sort((a, b) => b.valuePaise - a.valuePaise || a.symbol.localeCompare(b.symbol)),
    sold: sold.reverse(),
  };
}

/** Every sale, oldest first, and what is left. */
function profitOfSales(contents: EntryContent[], { securities }: PortfolioMarket) {
  const { owned, sales } = matchToOldestShares(contents, { isChargeCounted: () => true, bonusShares: "shareTheCost" });
  const sold = sales.map(({ date, securityId, symbol, quantity, priceTenThousandths, receivedPaise, lots }): Sale => {
    const costPaise = sumOf(lots, (lot) => lot.costPaise);
    return {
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
    };
  });
  return { owned, sold };
}

const ratiosAfter = ({ quantityRatios }: OwnedShares, { date }: DatedClose) => quantityRatios.filter((c) => c.date > date);

/** At `lastClose`, allowing for later changes in the number of shares, or at cost without one. */
export function holdingValuePaise(shares: OwnedShares, lastClose: DatedClose | null): number {
  if (lastClose === null) return sumOf(shares.lots, (lot) => lot.costPaise);
  const quantity = sumOf(shares.lots, (lot) => lot.quantity);
  const laterRatio = ratiosAfter(shares, lastClose).reduce((product, c) => product * c.ratio, 1);
  return Math.round((quantity * Math.round(lastClose.close * 100)) / laterRatio);
}

function priceHolding(
  securityId: string,
  shares: OwnedShares,
  { priceDate, securities }: PortfolioMarket,
): Omit<PricedHolding, "sharePct"> {
  const { symbol, lots } = shares;
  const security = securities.get(securityId);
  const lastClose = security?.lastClose ?? null;
  const quantity = sumOf(lots, (lot) => lot.quantity);
  const costPaise = sumOf(lots, (lot) => lot.costPaise);
  const valuePaise = holdingValuePaise(shares, lastClose);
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
    isCloseBeforeShareChange: lastClose !== null && ratiosAfter(shares, lastClose).length > 0,
    valuePaise,
    gainPaise,
    gainPct: gainPaise === null ? null : (gainPaise / costPaise) * 100,
  };
}

const cashMoves = (contents: EntryContent[]) => movesByDate(contents, ownerCashPaise);

/** What the owner added, or took out as a negative. */
function ownerCashPaise(content: EntryContent): number {
  return content.kind === "cash" ? cashChangePaise(content) : 0;
}

function movesByDate(contents: EntryContent[], paiseInOf: (content: EntryContent) => number): CashMove[] {
  const byDate = new Map<string, number>();
  for (const content of contents) {
    const paiseIn = paiseInOf(content);
    if (paiseIn !== 0) byDate.set(content.date, (byDate.get(content.date) ?? 0) + paiseIn);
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
