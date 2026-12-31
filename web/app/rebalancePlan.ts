/** The rules are in issues/web/0063-rebalance-plan.md. */

import type { RankedSecurity, RankingDay, SkipReason } from "./backtest";
import { hasLaterWeekdayInMonth, lastFinishedWeekday } from "./dates";
import { formatDay } from "./format";
import { tradeValuePaise } from "./money";
import type { EntryContent, HeldQuantity, Trade } from "./portfolio";
import type { Strategy } from "./strategy";
import { sumOf } from "./sum";
import { choosePurchases, hasStoppedTrading, largestHoldingValue, sharesToTrim, whySell } from "./tradingRules";

export const CASH_HELD_BACK_PCT = 1;
const NEXT_RANKED_COUNT = 10;

/** One between Rebalances judges no Holding: it only sells what is still waiting, and fills the empty places. */
export const PLAN_SCOPES = ["rebalance", "betweenRebalances"] as const;
export type PlanScope = (typeof PLAN_SCOPES)[number];

export interface PlanHolding extends RankedSecurity {
  quantity: number;
  /** Its last close, in rupees, on the share basis of `quantity`. */
  price: number;
  /** Null when it has no prices. */
  lastTradedOn: string | null;
  /** Why an earlier plan called for its sale, when that hasn't been made. */
  waitingSaleReason: string | null;
}

/** Of one Security on one side. */
export type TradeKey = `${Trade["side"]}:${string}`;
export const tradeKey = (side: Trade["side"], securityId: string): TradeKey => `${side}:${securityId}`;

export interface TradeTotal {
  key: TradeKey;
  side: Trade["side"];
  securityId: string;
  symbol: string;
  quantity: number;
  valuePaise: number;
}

/** Prices and amounts are in rupees, at the last close. */
interface PlanLine extends RankedSecurity {
  quantity: number;
  price: number;
  amount: number;
}
export interface PlannedSale extends PlanLine {
  reason: string;
  /** Whether an earlier plan called for it too. */
  isWaiting: boolean;
  /** When it didn't, the purchases don't count on its money or its place, unlike a Backtest's when it stopped trading for good. */
  tradedOnDataDay: boolean;
}
export interface PlannedTrim extends PlanLine {
  /** Percent of the Portfolio's value. */
  shareBefore: number;
  shareAfter: number;
}
export interface PlannedPurchase extends PlanLine {
  rank: number;
}

export type PlanNote =
  | { kind: "skipped"; reason: SkipReason; symbols: string[] }
  | { kind: "placesEmpty"; count: number }
  | { kind: "saleCancelled"; symbol: string }
  | { kind: "notJudged"; symbol: string }
  | { kind: "aboveTrimLimit"; symbol: string; reason: "notTraded" | "lastShare" };

export type PlanWarning =
  | { kind: "dataMayBeLate"; expectedDay: string }
  | { kind: "monthNotOver" }
  | { kind: "actionsToCheck"; symbols: string[] }
  | { kind: "cashBelowZero" };

/** Kept as it was shown. The Portfolio file stores this as JSON, so an incompatible change needs a new schema version. */
export interface RebalancePlan {
  madeAt: string;
  /** The Trading Day of its ranks and prices. */
  dataDay: string;
  scope: PlanScope;
  isFirstPurchase: boolean;
  strategy: Strategy;
  warnings: PlanWarning[];
  cashPaise: number;
  cashHeldBackPct: number;
  /** Holdings and cash, in rupees. */
  value: number;
  sales: PlannedSale[];
  trims: PlannedTrim[];
  /** In rank order, as are `nextRanked`. */
  purchases: PlannedPurchase[];
  /** For when a purchase can't be made. */
  nextRanked: PlannedPurchase[];
  /** After every trade that is expected, in rupees, with what is held back. */
  cashLeft: number;
  notes: PlanNote[];
  /** All that had been entered when it was made, so aren't an answer to it. */
  tradesBefore: TradeTotal[];
}

export interface PlanInputs
  extends Pick<
    RebalancePlan,
    "madeAt" | "dataDay" | "scope" | "strategy" | "warnings" | "cashPaise" | "cashHeldBackPct" | "tradesBefore"
  > {
  holdings: PlanHolding[];
  /** Of `dataDay`, with a standing for each Holding that traded. */
  rankingDay: RankingDay;
  /** Unadjusted, of every Security that traded on `dataDay`. */
  closes: Map<string, number>;
}

export function makePlan({ holdings, rankingDay, closes, ...inputs }: PlanInputs): RebalancePlan {
  const { dataDay, scope, cashPaise, cashHeldBackPct } = inputs;
  const strategy = structuredClone(inputs.strategy);
  const isRebalance = scope === "rebalance";
  const notes: PlanNote[] = [];
  const sales: PlannedSale[] = [];
  const kept: PlanHolding[] = [];
  let cash = cashPaise / 100;
  const value = cash + sumOf(holdings, (h) => h.quantity * h.price);

  for (const holding of holdings) {
    const { securityId, symbol, lastTradedOn, waitingSaleReason } = holding;
    const standing = isRebalance ? rankingDay.standings.get(securityId) : undefined;
    const tradedOnDataDay = closes.has(securityId);
    const hasStopped = isRebalance && !tradedOnDataDay && lastTradedOn !== null && hasStoppedTrading(lastTradedOn, dataDay);
    let reason = standing ? whySell(standing, strategy.exitRank) : waitingSaleReason;
    if (hasStopped) reason = `stopped trading, last close ${formatDay(lastTradedOn)}`;
    if (reason === null) {
      if (waitingSaleReason !== null) notes.push({ kind: "saleCancelled", symbol });
      else if (isRebalance && !standing) notes.push({ kind: "notJudged", symbol });
      kept.push(holding);
      continue;
    }
    const line = planLine(holding, holding.quantity, holding.price);
    sales.push({ ...line, reason, isWaiting: waitingSaleReason !== null, tradedOnDataDay });
    if (tradedOnDataDay) cash += line.amount;
    else kept.push(holding);
  }

  const mostPerHolding = largestHoldingValue(value, strategy.trimLimit);
  const trims: PlannedTrim[] = [];
  const toBeSold = new Set(sales.map((s) => s.securityId));
  for (const holding of isRebalance ? kept.filter((h) => !toBeSold.has(h.securityId)) : []) {
    const { securityId, symbol, quantity: heldQuantity, price } = holding;
    const trim = sharesToTrim(heldQuantity, price, mostPerHolding);
    if (!trim) continue;
    if (!closes.has(securityId)) {
      notes.push({ kind: "aboveTrimLimit", symbol, reason: "notTraded" });
      continue;
    }
    if (trim.quantity < trim.wanted) notes.push({ kind: "aboveTrimLimit", symbol, reason: "lastShare" });
    if (trim.quantity === 0) continue;
    const line = planLine(holding, trim.quantity, price);
    const shareOf = (quantity: number) => (quantity * price * 100) / value;
    trims.push({ ...line, shareBefore: shareOf(heldQuantity), shareAfter: shareOf(heldQuantity - trim.quantity) });
    cash += line.amount;
  }

  const emptyPlaces = strategy.stockCount - kept.length;
  const choice = {
    rankingDay,
    trades: new Map([...closes].map(([securityId, close]) => [securityId, { open: close, locked: null }])),
    unavailable: new Set(holdings.map((h) => h.securityId)),
    mostPerHolding,
  };
  let purchases: PlannedPurchase[] = [];
  let nextPlaceMoney = 0;
  if (emptyPlaces > 0) {
    const chosen = choosePurchases({ ...choice, emptyPlaces, cash: cashToSpend(cash, cashHeldBackPct) });
    nextPlaceMoney = chosen.placeMoney;
    purchases = chosen.purchases.map(purchaseLine);
    for (const reason of Object.keys(chosen.skipped) as SkipReason[]) {
      if (chosen.skipped[reason].length > 0) notes.push({ kind: "skipped", reason, symbols: chosen.skipped[reason] });
    }
    const stillEmpty = emptyPlaces - purchases.length;
    if (stillEmpty > 0) notes.push({ kind: "placesEmpty", count: stillEmpty });
  } else {
    // A sale that isn't counted on may still be made, and then needs a replacement.
    const uncertain = sales.filter((s) => !s.tradedOnDataDay);
    const cashThen = cash + sumOf(uncertain, (s) => s.amount);
    if (uncertain.length > 0) nextPlaceMoney = cashToSpend(cashThen, cashHeldBackPct) / uncertain.length;
  }
  const nextRanked = choosePurchases({
    ...choice,
    unavailable: new Set([...choice.unavailable, ...purchases.map((p) => p.securityId)]),
    emptyPlaces: NEXT_RANKED_COUNT,
    cash: nextPlaceMoney * NEXT_RANKED_COUNT,
  }).purchases.map(purchaseLine);

  return {
    ...inputs,
    isFirstPurchase: holdings.length === 0,
    strategy,
    value,
    sales,
    trims,
    purchases,
    nextRanked,
    cashLeft: cash - sumOf(purchases, (p) => p.amount),
    notes,
  };
}

const cashToSpend = (cash: number, heldBackPct: number) => Math.max(0, cash) * (1 - heldBackPct / 100);

function planLine({ securityId, symbol, name }: RankedSecurity, quantity: number, price: number): PlanLine {
  return { securityId, symbol, name, quantity, price, amount: quantity * price };
}

function purchaseLine({ security, rank, price, quantity }: ReturnType<typeof choosePurchases>["purchases"][number]): PlannedPurchase {
  return { ...planLine(security, quantity, price), rank };
}

export function tradeTotals(contents: EntryContent[]): TradeTotal[] {
  const totals = new Map<TradeKey, TradeTotal>();
  for (const content of contents) {
    if (content.kind !== "trades") continue;
    for (const { side, securityId, symbol, quantity, priceTenThousandths } of content.trades) {
      const valuePaise = tradeValuePaise(quantity, priceTenThousandths);
      addTo(totals, { key: tradeKey(side, securityId), side, securityId, symbol, quantity, valuePaise }, 1);
    }
  }
  return [...totals.values()];
}

function addTo(totals: Map<TradeKey, TradeTotal>, total: TradeTotal, sign: 1 | -1): void {
  const before = totals.get(total.key);
  totals.set(total.key, {
    ...total,
    quantity: (before?.quantity ?? 0) + sign * total.quantity,
    valuePaise: (before?.valuePaise ?? 0) + sign * total.valuePaise,
  });
}

type TradesBefore = Pick<RebalancePlan, "tradesBefore">;

/**
 * The trades entered since a plan was made, up to when the next one was; `next` is null for the latest
 * plan. By when they were entered and not their dates, since a plan already allows for all it could see.
 */
export function tradesSince(plan: TradesBefore, contents: EntryContent[], next: TradesBefore | null): TradeTotal[] {
  const totals = new Map<TradeKey, TradeTotal>();
  for (const total of next?.tradesBefore ?? tradeTotals(contents)) addTo(totals, total, 1);
  for (const total of plan.tradesBefore) addTo(totals, total, -1);
  return [...totals.values()].filter((t) => t.quantity > 0);
}

export interface ComparedTrade {
  key: TradeKey;
  side: Trade["side"];
  symbol: string;
  /** Zero for one of the next ranked, and for a trade that wasn't in the plan. */
  planned: number;
  entered: { quantity: number; valuePaise: number } | null;
  isDifferent: boolean;
  /** Whether the owner can say it won't be done. */
  canSkip: boolean;
}

/** In the plan's order, then the trades that weren't in it. */
export function comparePlan({ sales, trims, purchases, nextRanked }: RebalancePlan, entered: TradeTotal[]): ComparedTrade[] {
  const left = new Map(entered.map((total) => [total.key, total]));
  const compare = (side: Trade["side"], { securityId, symbol }: PlanLine, planned: number): ComparedTrade => {
    const key = tradeKey(side, securityId);
    const total = left.get(key);
    left.delete(key);
    return {
      key,
      side,
      symbol,
      planned,
      entered: total ? { quantity: total.quantity, valuePaise: total.valuePaise } : null,
      isDifferent: (total?.quantity ?? 0) !== planned,
      canSkip: true,
    };
  };
  const planned = [
    ...[...sales, ...trims].map((line) => compare("sell", line, line.quantity)),
    ...purchases.map((line) => compare("buy", line, line.quantity)),
    ...nextRanked.map((line) => compare("buy", line, 0)),
  ];
  const unplanned = [...left.values()].map(({ key, side, symbol, quantity, valuePaise }) => ({
    key, side, symbol, planned: 0, entered: { quantity, valuePaise }, isDifferent: true, canSkip: false,
  }));
  return [...planned, ...unplanned];
}

interface SincePlan {
  entered: TradeTotal[];
  held: HeldQuantity[];
  /** What the owner said won't be sold or bought. */
  notDoing: Set<string>;
}

export function salesStillWaiting({ sales }: RebalancePlan, { entered, held, notDoing }: SincePlan): PlannedSale[] {
  const quantityHeld = new Map(held.map((h) => [h.securityId, h.quantity]));
  const quantityEntered = new Map(entered.map((t) => [t.key, t.quantity]));
  return sales.filter(({ securityId }) => {
    if (notDoing.has(tradeKey("sell", securityId))) return false;
    // By what is left rather than what was sold, as a split may have changed the quantity since.
    return (quantityHeld.get(securityId) ?? 0) > (quantityEntered.get(tradeKey("buy", securityId)) ?? 0);
  });
}

export interface PurchasesNow {
  purchases: PlannedPurchase[];
  emptyPlaces: number;
  /** After them, in rupees. */
  cashLeft: number;
}

/**
 * The purchases left to make, at the plan's own ranks and closes. Until a sale is entered, its sales
 * are still expected; after that, only the ones entered count. Null when nothing has happened since the plan.
 */
export function purchasesNow(
  plan: RebalancePlan,
  { entered, held, notDoing, cashPaise, valuePaise }: SincePlan & { cashPaise: number; valuePaise: number },
): PurchasesNow | null {
  if (entered.length === 0 && notDoing.size === 0 && cashPaise === plan.cashPaise) return null;
  const heldIds = new Set(held.map((h) => h.securityId));
  const areSalesEntered = entered.some((t) => t.side === "sell");
  const isStillToCome = ({ securityId }: PlanLine) =>
    !areSalesEntered && heldIds.has(securityId) && !notDoing.has(tradeKey("sell", securityId));
  const salesToCome = plan.sales.filter((s) => s.tradedOnDataDay && isStillToCome(s));
  const goingIds = new Set(salesToCome.map((s) => s.securityId));
  const cash = cashPaise / 100 + sumOf([...salesToCome, ...plan.trims.filter(isStillToCome)], (line) => line.amount);

  const emptyPlaces = plan.strategy.stockCount - [...heldIds].filter((id) => !goingIds.has(id)).length;
  if (emptyPlaces <= 0) return { purchases: [], emptyPlaces: 0, cashLeft: cash };

  const candidates = [...plan.purchases, ...plan.nextRanked].filter((p) => !notDoing.has(tradeKey("buy", p.securityId)));
  const { purchases } = choosePurchases({
    rankingDay: { ranking: candidates, pastExitLimit: new Set() },
    trades: new Map(candidates.map((p) => [p.securityId, { open: p.price, locked: null }])),
    unavailable: heldIds,
    emptyPlaces,
    cash: cashToSpend(cash, plan.cashHeldBackPct),
    mostPerHolding: largestHoldingValue(valuePaise / 100, plan.strategy.trimLimit),
  });
  const rankInPlan = new Map(candidates.map((p) => [p.securityId, p.rank]));
  const lines = purchases.map((p) => purchaseLine({ ...p, rank: rankInPlan.get(p.security.securityId)! }));
  return { purchases: lines, emptyPlaces, cashLeft: cash - sumOf(lines, (p) => p.amount) };
}

/** What the owner should check before trusting a plan made now. */
export function planWarnings({
  now,
  dataDay,
  scope,
  hasHoldings,
  waitingActionSymbols,
  cashPaise,
}: {
  now: Date;
  dataDay: string;
  scope: PlanScope;
  hasHoldings: boolean;
  /** Of Corporate Actions that nothing has been recorded about. */
  waitingActionSymbols: string[];
  cashPaise: number;
}): PlanWarning[] {
  const warnings: PlanWarning[] = [];
  const expectedDay = lastFinishedWeekday(now);
  if (dataDay < expectedDay) warnings.push({ kind: "dataMayBeLate", expectedDay });
  if (scope === "rebalance" && hasHoldings && hasLaterWeekdayInMonth(dataDay)) warnings.push({ kind: "monthNotOver" });
  if (waitingActionSymbols.length > 0) warnings.push({ kind: "actionsToCheck", symbols: [...new Set(waitingActionSymbols)] });
  if (cashPaise < 0) warnings.push({ kind: "cashBelowZero" });
  return warnings;
}
