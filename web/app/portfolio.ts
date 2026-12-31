import { formatDay, formatQuantity } from "./format";
import { HUNDRED_PERCENT_TEN_THOUSANDTHS, percentToText, tradeValuePaise } from "./money";

/** The charges a contract note prints for a day, in its order. */
export const DAY_CHARGES = [
  { type: "brokerage", label: "Brokerage" },
  { type: "exchange", label: "Exchange transaction charges" },
  { type: "clearing", label: "Clearing charges" },
  { type: "cgst", label: "CGST" },
  { type: "sgst", label: "SGST" },
  { type: "igst", label: "IGST" },
  { type: "stt", label: "Securities transaction tax" },
  { type: "sebi", label: "SEBI turnover fees" },
  { type: "stampDuty", label: "Stamp duty" },
  { type: "other", label: "Other" },
] as const;
export type DayChargeType = (typeof DAY_CHARGES)[number]["type"];
/** In paise. A type that wasn't charged is left out. */
export type DayCharges = Partial<Record<DayChargeType, number>>;

export const SEPARATE_CHARGES = [
  { type: "dp", label: "DP charge" },
  { type: "account", label: "Account fee" },
  { type: "other", label: "Other charge" },
] as const;
export type SeparateChargeType = (typeof SEPARATE_CHARGES)[number]["type"];

export interface PickedSecurity {
  securityId: string;
  /** The symbol it had on the entry's date. */
  symbol: string;
}

export interface Trade extends PickedSecurity {
  side: "buy" | "sell";
  quantity: number;
  priceTenThousandths: number;
}

/** Those that change the number of shares held, in the order that ones on the same ex-date take effect. */
export const SHARE_CHANGES = [
  { type: "split", label: "Split" },
  { type: "consolidation", label: "Consolidation" },
  { type: "bonus", label: "Bonus" },
] as const;
export type ShareChangeType = (typeof SHARE_CHANGES)[number]["type"];

export const CORPORATE_ACTIONS = [
  ...SHARE_CHANGES,
  { type: "demerger", label: "Demerger" },
  { type: "rights", label: "Rights issue" },
] as const;
export type CorporateActionType = (typeof CORPORATE_ACTIONS)[number]["type"];

/** What one entry says happened. The Portfolio file stores this as JSON, so an incompatible change needs a new schema version. */
export type EntryContent =
  | { kind: "trades"; date: string; trades: Trade[]; charges: DayCharges }
  | {
      kind: "charge";
      date: string;
      chargeType: SeparateChargeType;
      amountPaise: number;
      security: PickedSecurity | null;
    }
  | { kind: "cash"; date: string; direction: "added" | "withdrawn"; amountPaise: number }
  /** Paid to the owner's bank, so never part of the Portfolio's cash. */
  | { kind: "dividend"; date: string; security: PickedSecurity; amountPaise: number }
  | ShareChange
  | Demerger
  /** The owner's answer that a Corporate Action found for a Holding needs nothing recorded. */
  | { kind: "dismissedAction"; date: string; security: PickedSecurity; actionType: CorporateActionType };

export interface ShareChange {
  kind: "shareChange";
  /** The ex-date: shares bought on it are not changed. */
  date: string;
  security: PickedSecurity;
  changeType: ShareChangeType;
  /** Held when it was recorded. */
  quantityBefore: number;
  quantityAfter: number;
  /** When bonus shares were allotted, which tax counts them from. Left out when it wasn't entered. */
  allottedOn?: string;
  /** Paid to the owner's bank for a fraction of a share. */
  fractionPaise: number;
}

export interface Demerger {
  kind: "demerger";
  /** The ex-date. */
  date: string;
  security: PickedSecurity;
  received: PickedSecurity;
  /** Held of the company that demerged when it was recorded. */
  quantityBefore: number;
  quantityReceived: number;
  /**
   * How much of the cost before the ex-date moves to the shares received, in ten-thousandths of a
   * percent. A demerger into several companies has an entry for each.
   */
  costMovedPctTenThousandths: number;
  /** Paid to the owner's bank for a fraction of a share. */
  fractionPaise: number;
}

export type EntryKind = EntryContent["kind"];

export const TRADE_SIDE_LABELS: Record<Trade["side"], string> = { buy: "Bought", sell: "Sold" };

export function corporateActionLabel(type: CorporateActionType): string {
  return CORPORATE_ACTIONS.find((a) => a.type === type)!.label;
}

export function entryLabel(content: Exclude<EntryContent, { kind: "trades" }>): string {
  switch (content.kind) {
    case "cash":
      return content.direction === "added" ? "Cash added" : "Cash taken out";
    case "charge":
      return SEPARATE_CHARGES.find((c) => c.type === content.chargeType)!.label;
    case "dividend":
      return "Dividend";
    case "shareChange": {
      const { changeType, quantityBefore, quantityAfter, allottedOn } = content;
      const allotted = allottedOn ? `, allotted ${formatDay(allottedOn)}` : "";
      return `${corporateActionLabel(changeType)}: ${formatQuantity(quantityBefore)} became ${formatQuantity(quantityAfter)}${allotted}`;
    }
    case "demerger": {
      const { quantityReceived, received, costMovedPctTenThousandths } = content;
      return `Demerger: ${formatQuantity(quantityReceived)} ${received.symbol} received with ${percentToText(costMovedPctTenThousandths)}% of the cost`;
    }
    case "dismissedAction":
      return `${corporateActionLabel(content.actionType)} dismissed`;
  }
}

/**
 * A day's charges split across its trades by value, in the order of `trades`. Each type is split
 * by itself and adds up exactly: the paise left after rounding down go to the largest remainders.
 */
export function splitDayCharges(trades: Trade[], charges: DayCharges): DayCharges[] {
  const weights = trades.map((t) => BigInt(t.quantity) * BigInt(t.priceTenThousandths));
  const totalWeight = weights.reduce((sum, w) => sum + w, 0n);
  const split: DayCharges[] = trades.map(() => ({}));

  for (const [type, paise] of Object.entries(charges) as [DayChargeType, number][]) {
    const parts = weights.map((weight, tradeIndex) => {
      const exact = BigInt(paise) * weight;
      return { tradeIndex, paise: Number(exact / totalWeight), remainder: exact % totalWeight };
    });
    let left = paise - parts.reduce((sum, p) => sum + p.paise, 0);
    parts.sort((a, b) => (a.remainder === b.remainder ? a.tradeIndex - b.tradeIndex : a.remainder > b.remainder ? -1 : 1));
    for (const part of parts) {
      split[part.tradeIndex]![type] = part.paise + (left > 0 ? 1 : 0);
      left--;
    }
  }
  return split;
}

export function totalPaise(charges: DayCharges): number {
  return Object.values(charges).reduce((sum, paise) => sum + paise, 0);
}

/** What an entry does to the Portfolio's cash; negative when it takes money. */
export function cashChangePaise(content: EntryContent): number {
  switch (content.kind) {
    case "trades":
      return content.trades.reduce((sum, t) => {
        const value = tradeValuePaise(t.quantity, t.priceTenThousandths);
        return t.side === "sell" ? sum + value : sum - value;
      }, -totalPaise(content.charges));
    case "charge":
      return -content.amountPaise;
    case "cash":
      return content.direction === "added" ? content.amountPaise : -content.amountPaise;
    case "dividend":
    case "shareChange":
    case "demerger":
    case "dismissedAction":
      return 0;
  }
}

export function entryPaidToBankPaise(content: EntryContent): number {
  switch (content.kind) {
    case "dividend":
      return content.amountPaise;
    case "shareChange":
    case "demerger":
      return content.fractionPaise;
    default:
      return 0;
  }
}

/** What an entry does on its date comes in this order. Corporate Actions change only what was held before it. */
function orderWithinDay(content: EntryContent): number {
  switch (content.kind) {
    case "shareChange":
      return SHARE_CHANGES.findIndex((c) => c.type === content.changeType);
    case "demerger":
      return SHARE_CHANGES.length;
    default:
      return SHARE_CHANGES.length + 1;
  }
}

export function inOrderOfEffect(contents: EntryContent[]): EntryContent[] {
  return [...contents].sort((a, b) => a.date.localeCompare(b.date) || orderWithinDay(a) - orderWithinDay(b));
}

/**
 * What an action gave for `held` shares. It differs from the quantity recorded only when an earlier
 * entry has been added or corrected since; there is always one share, to carry the cost.
 */
export function quantityGiven(action: ShareChange | Demerger, held: number): number {
  const recorded = action.kind === "demerger" ? action.quantityReceived : action.quantityAfter;
  return Math.max(1, Math.floor((held * recorded) / action.quantityBefore));
}

export interface HeldQuantity extends PickedSecurity {
  quantity: number;
}

export interface Oversale {
  date: string;
  symbol: string;
  sold: number;
  /** Held before that day, and bought on it. */
  available: number;
}

/** A Corporate Action's entry that can't be right. */
export interface InvalidAction {
  content: ShareChange | Demerger;
  problem: "notHeld" | "recordedTwice" | "allCostMoved";
}

/** One recorded for a different number of shares than the entries before it now add up to. */
export interface OutdatedAction {
  content: ShareChange | Demerger;
  held: number;
}

export interface WorkedOutPortfolio {
  cashPaise: number;
  /** By symbol. */
  held: HeldQuantity[];
  /** Cash at the end of each date with an entry, oldest first. */
  cashByDate: Map<string, number>;
  /** Sales of more than was held, oldest first. */
  oversales: Oversale[];
  /** Oldest first. */
  invalidActions: InvalidAction[];
  /** Oldest first. */
  outdatedActions: OutdatedAction[];
}

/**
 * Cash and quantities held, from every entry in any order. A day counts as a whole, since a
 * contract note doesn't say which of its trades came first.
 */
export function workOutPortfolio(contents: EntryContent[]): WorkedOutPortfolio {
  const byDate = new Map<string, EntryContent[]>();
  for (const content of inOrderOfEffect(contents)) {
    byDate.set(content.date, [...(byDate.get(content.date) ?? []), content]);
  }
  const holdings = new Map<string, HeldQuantity>();
  const cashByDate = new Map<string, number>();
  const oversales: Oversale[] = [];
  const invalidActions: InvalidAction[] = [];
  const outdatedActions: OutdatedAction[] = [];
  const recordedActions = new Set<string>();
  const costMovedPcts = new Map<string, number>();
  let cashPaise = 0;

  const applyAction = (content: ShareChange | Demerger) => {
    const { date, security } = content;
    const key = [date, security.securityId, content.kind === "demerger" ? content.received.securityId : content.changeType].join();
    if (recordedActions.has(key)) return invalidActions.push({ content, problem: "recordedTwice" });
    recordedActions.add(key);
    const held = holdings.get(security.securityId)?.quantity ?? 0;
    if (held <= 0) return invalidActions.push({ content, problem: "notHeld" });
    if (held !== content.quantityBefore) outdatedActions.push({ content, held });
    const given = quantityGiven(content, held);
    if (content.kind === "shareChange") return holdings.set(security.securityId, { ...security, quantity: given });

    const demergedKey = [date, security.securityId].join();
    const costMovedPct = (costMovedPcts.get(demergedKey) ?? 0) + content.costMovedPctTenThousandths;
    costMovedPcts.set(demergedKey, costMovedPct);
    if (costMovedPct >= HUNDRED_PERCENT_TEN_THOUSANDTHS) return invalidActions.push({ content, problem: "allCostMoved" });
    const before = holdings.get(content.received.securityId)?.quantity ?? 0;
    return holdings.set(content.received.securityId, { ...content.received, quantity: before + given });
  };

  for (const [date, dayContents] of byDate) {
    const soldToday = new Map<string, number>();
    for (const content of dayContents) {
      cashPaise += cashChangePaise(content);
      if (content.kind === "shareChange" || content.kind === "demerger") applyAction(content);
      if (content.kind !== "trades") continue;
      for (const { side, securityId, symbol, quantity } of content.trades) {
        const before = holdings.get(securityId)?.quantity ?? 0;
        holdings.set(securityId, { securityId, symbol, quantity: side === "buy" ? before + quantity : before - quantity });
        if (side === "sell") soldToday.set(securityId, (soldToday.get(securityId) ?? 0) + quantity);
      }
    }
    cashByDate.set(date, cashPaise);
    for (const [securityId, sold] of soldToday) {
      const { symbol, quantity } = holdings.get(securityId)!;
      if (quantity < 0) oversales.push({ date, symbol, sold, available: sold + quantity });
    }
  }

  return {
    cashPaise,
    held: [...holdings.values()]
      .filter((h) => h.quantity !== 0)
      .sort((a, b) => a.symbol.localeCompare(b.symbol)),
    cashByDate,
    oversales,
    invalidActions,
    outdatedActions,
  };
}
