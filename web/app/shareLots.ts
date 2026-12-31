import { HUNDRED_PERCENT_TEN_THOUSANDTHS, tradeValuePaise } from "./money";
import {
  inOrderOfEffect,
  quantityGiven,
  splitDayCharges,
  totalPaise,
  type DayChargeType,
  type Demerger,
  type EntryContent,
  type PickedSecurity,
  type ShareChange,
  type Trade,
} from "./portfolio";
import { sumOf } from "./sum";

/** Shares bought together. */
export interface Lot {
  boughtOn: string;
  quantity: number;
  costPaise: number;
}

export interface OwnedShares {
  symbol: string;
  /** Oldest first. */
  lots: Lot[];
  quantityRatios: { date: string; ratio: number }[];
  /** What each demerger of the date is a percentage of. */
  beforeDemergers?: { date: string; lots: Lot[] };
}

export interface MatchedSale extends PickedSecurity {
  date: string;
  quantity: number;
  priceTenThousandths: number;
  /** After the sale's part of the day's charges that count. */
  receivedPaise: number;
  /** The shares sold, oldest first, with what they cost. */
  lots: Lot[];
}

/** Where the profit of a sale and its gain for tax differ. */
export interface CostRules {
  isChargeCounted(type: DayChargeType): boolean;
  bonusShares: "shareTheCost" | "costNothing";
}

/** Every sale, oldest first, matched to the oldest shares held, and what is left. */
export function matchToOldestShares(contents: EntryContent[], rules: CostRules) {
  const owned = new Map<string, OwnedShares>();
  const sales: MatchedSale[] = [];
  const sharesOf = ({ securityId, symbol }: PickedSecurity): OwnedShares => {
    const shares = owned.get(securityId) ?? { symbol, lots: [], quantityRatios: [] };
    shares.symbol = symbol;
    owned.set(securityId, shares);
    return shares;
  };

  for (const step of stepsOf(contents, rules)) {
    if (step.kind === "shareChange") {
      changeShares(sharesOf(step.security), step, rules);
      continue;
    }
    if (step.kind === "demerger") {
      demerge(sharesOf(step.security), sharesOf(step.received), step);
      continue;
    }
    const { date, side, securityId, symbol, quantity, priceTenThousandths, chargesPaise } = step;
    const tradePaise = tradeValuePaise(quantity, priceTenThousandths);
    const shares = sharesOf(step);
    if (side === "buy") {
      shares.lots = oldestFirst([...shares.lots, { boughtOn: date, quantity, costPaise: tradePaise + chargesPaise }]);
      continue;
    }
    const lots = removeOldest(shares.lots, quantity);
    sales.push({ date, securityId, symbol, quantity, priceTenThousandths, receivedPaise: tradePaise - chargesPaise, lots });
  }
  return { owned, sales };
}

function oldestFirst(lots: Lot[]): Lot[] {
  return [...lots].sort((a, b) => a.boughtOn.localeCompare(b.boughtOn));
}

type TradeStep = Trade & { kind: "trade"; date: string; chargesPaise: number };

/** Everything that changes the shares owned, in the order it takes effect. */
function stepsOf(contents: EntryContent[], { isChargeCounted }: CostRules): (ShareChange | Demerger | TradeStep)[] {
  const steps = inOrderOfEffect(contents).flatMap((content): (ShareChange | Demerger | TradeStep)[] => {
    if (content.kind === "shareChange" || content.kind === "demerger") return [content];
    if (content.kind !== "trades") return [];
    const counted = Object.entries(content.charges).filter(([type]) => isChargeCounted(type as DayChargeType));
    const split = splitDayCharges(content.trades, Object.fromEntries(counted));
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

function changeShares(shares: OwnedShares, change: ShareChange, { bonusShares }: CostRules): void {
  const before = sumOf(shares.lots, (lot) => lot.quantity);
  const after = quantityGiven(change, before);
  if (change.changeType !== "bonus" || bonusShares === "shareTheCost") shares.lots = shareOut(shares.lots, after);
  else if (after > before) {
    const boughtOn = change.allottedOn ?? change.date;
    shares.lots = oldestFirst([...shares.lots, { boughtOn, quantity: after - before, costPaise: 0 }]);
  }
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
  received.lots = oldestFirst([...received.lots, ...shareOut(moved, quantity)]);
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

function removeOldest(lots: Lot[], quantity: number): Lot[] {
  let left = quantity;
  const takenLots: Lot[] = [];
  while (left > 0) {
    const lot = lots[0];
    if (!lot) throw new Error("More shares were sold than held, which the Portfolio file refuses to save");
    const taken = Math.min(left, lot.quantity);
    const takenPaise = Math.round(lot.costPaise * (taken / lot.quantity));
    takenLots.push({ ...lot, quantity: taken, costPaise: takenPaise });
    left -= taken;
    // The rounding stays with the shares that are left, so no paisa is lost.
    if (taken === lot.quantity) lots.shift();
    else lots[0] = { ...lot, quantity: lot.quantity - taken, costPaise: lot.costPaise - takenPaise };
  }
  return takenLots;
}
