import { monthsBefore } from "./dates";
import { tradeValuePaise, HUNDRED_PERCENT_TEN_THOUSANDTHS } from "./money";
import {
  DAY_CHARGES,
  SEPARATE_CHARGES,
  cashChangePaise,
  inOrderOfEffect,
  entryPaidToBankPaise,
  quantityGiven,
  splitDayCharges,
  totalPaise,
  workOutPortfolio,
  type Demerger,
  type EntryContent,
  type OutdatedAction,
  type PickedSecurity,
  type ShareChange,
  type Trade,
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
  const { owned, sold } = matchSales(contents, market);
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

function sumOf<T>(items: T[], value: (item: T) => number): number {
  return items.reduce((sum, item) => sum + value(item), 0);
}

/** Shares bought together and not sold yet. */
interface Lot {
  boughtOn: string;
  quantity: number;
  costPaise: number;
}

interface OwnedShares {
  symbol: string;
  /** Oldest first. */
  lots: Lot[];
  quantityRatios: { date: string; ratio: number }[];
  /** What each demerger of the date is a percentage of. */
  beforeDemergers?: { date: string; lots: Lot[] };
}

/** Every sale, oldest first, matched to the oldest shares held, and what is left. */
function matchSales(contents: EntryContent[], { securities }: PortfolioMarket) {
  const owned = new Map<string, OwnedShares>();
  const sold: Sale[] = [];
  const sharesOf = ({ securityId, symbol }: PickedSecurity): OwnedShares => {
    const shares = owned.get(securityId) ?? { symbol, lots: [], quantityRatios: [] };
    shares.symbol = symbol;
    owned.set(securityId, shares);
    return shares;
  };

  for (const step of stepsOf(contents)) {
    if (step.kind === "shareChange") {
      changeShares(sharesOf(step.security), step);
      continue;
    }
    if (step.kind === "demerger") {
      demerge(sharesOf(step.security), sharesOf(step.received), step);
      continue;
    }
    const { date, side, securityId, symbol, quantity, priceTenThousandths, chargesPaise } = step;
    const tradePaise = tradeValuePaise(quantity, priceTenThousandths);
    const { lots } = sharesOf(step);
    if (side === "buy") {
      lots.push({ boughtOn: date, quantity, costPaise: tradePaise + chargesPaise });
      continue;
    }
    const costPaise = takeOldest(lots, quantity);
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
  return { owned, sold };
}

type TradeStep = Trade & { kind: "trade"; date: string; chargesPaise: number };

/** Everything that changes the shares owned, in the order it takes effect. */
function stepsOf(contents: EntryContent[]): (ShareChange | Demerger | TradeStep)[] {
  const steps = inOrderOfEffect(contents).flatMap((content): (ShareChange | Demerger | TradeStep)[] => {
    if (content.kind === "shareChange" || content.kind === "demerger") return [content];
    if (content.kind !== "trades") return [];
    const split = splitDayCharges(content.trades, content.charges);
    return content.trades.map((trade, i) => ({
      ...trade,
      kind: "trade",
      date: content.date,
      chargesPaise: totalPaise(split[i]!),
    }));
  });
  // A contract note doesn't say which trades came first, so a day's purchases can cover its sales.
  const isSale = (step: (typeof steps)[number]) => step.kind === "trade" && step.side === "sell";
  return steps.sort((a, b) => a.date.localeCompare(b.date) || Number(isSale(a)) - Number(isSale(b)));
}

function changeShares(shares: OwnedShares, change: ShareChange): void {
  const before = sumOf(shares.lots, (lot) => lot.quantity);
  const after = quantityGiven(change, before);
  shares.lots = shareOut(shares.lots, after);
  shares.quantityRatios.push({ date: change.date, ratio: after / before });
}

function demerge(old: OwnedShares, received: OwnedShares, demerger: Demerger): void {
  const { date, costMovedPctTenThousandths } = demerger;
  if (old.beforeDemergers?.date !== date) old.beforeDemergers = { date, lots: old.lots };
  const moved = old.beforeDemergers.lots.map((lot) => ({
    ...lot,
    costPaise: Math.floor((lot.costPaise * costMovedPctTenThousandths) / HUNDRED_PERCENT_TEN_THOUSANDTHS),
  }));
  old.lots = old.lots.map((lot, i) => ({ ...lot, costPaise: lot.costPaise - moved[i]!.costPaise }));
  const quantity = quantityGiven(demerger, sumOf(old.lots, (lot) => lot.quantity));
  received.lots = [...received.lots, ...shareOut(moved, quantity)].sort((a, b) => a.boughtOn.localeCompare(b.boughtOn));
}

/** `quantity` whole shares in place of the ones in `lots`, in proportion. The total cost stays the same. */
function shareOut(lots: Lot[], quantity: number): Lot[] {
  const total = sumOf(lots, (lot) => lot.quantity);
  const result: Lot[] = [];
  let sharesBefore = 0;
  let given = 0;
  let unplacedPaise = 0;
  for (const lot of lots) {
    sharesBefore += lot.quantity;
    const next = Math.floor((sharesBefore * quantity) / total);
    const costPaise = lot.costPaise + unplacedPaise;
    // A lot too small for a whole share leaves its cost to the next one. The last always gets a share.
    if (next === given) unplacedPaise = costPaise;
    else {
      result.push({ ...lot, quantity: next - given, costPaise });
      unplacedPaise = 0;
    }
    given = next;
  }
  return result;
}

function takeOldest(lots: Lot[], quantity: number): number {
  let left = quantity;
  let costPaise = 0;
  while (left > 0) {
    const lot = lots[0];
    if (!lot) throw new Error("More shares were sold than held, which the Portfolio file refuses to save");
    const taken = Math.min(left, lot.quantity);
    const takenPaise = Math.round(lot.costPaise * (taken / lot.quantity));
    costPaise += takenPaise;
    left -= taken;
    // The rounding stays with the shares that are left, so no paisa is lost.
    if (taken === lot.quantity) lots.shift();
    else lots[0] = { ...lot, quantity: lot.quantity - taken, costPaise: lot.costPaise - takenPaise };
  }
  return costPaise;
}

function priceHolding(
  securityId: string,
  { symbol, lots, quantityRatios }: OwnedShares,
  { priceDate, securities }: PortfolioMarket,
): Omit<PricedHolding, "sharePct"> {
  const security = securities.get(securityId);
  const lastClose = security?.lastClose ?? null;
  const quantity = sumOf(lots, (lot) => lot.quantity);
  const costPaise = sumOf(lots, (lot) => lot.costPaise);
  const laterChanges = quantityRatios.filter((c) => lastClose !== null && c.date > lastClose.date);
  const laterRatio = laterChanges.reduce((product, c) => product * c.ratio, 1);
  const valuePaise = lastClose ? Math.round((quantity * Math.round(lastClose.close * 100)) / laterRatio) : costPaise;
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
    isCloseBeforeShareChange: laterChanges.length > 0,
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
