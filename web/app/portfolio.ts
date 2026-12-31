import { tradeValuePaise } from "./money";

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
  | { kind: "cash"; date: string; direction: "added" | "withdrawn"; amountPaise: number };
export type EntryKind = EntryContent["kind"];

export const TRADE_SIDE_LABELS: Record<Trade["side"], string> = { buy: "Bought", sell: "Sold" };

export function entryLabel(content: Extract<EntryContent, { kind: "charge" | "cash" }>): string {
  if (content.kind === "cash") return content.direction === "added" ? "Cash added" : "Cash taken out";
  return SEPARATE_CHARGES.find((c) => c.type === content.chargeType)!.label;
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
  }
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

export interface WorkedOutPortfolio {
  cashPaise: number;
  /** By symbol. */
  held: HeldQuantity[];
  /** Cash at the end of each date with an entry, oldest first. */
  cashByDate: Map<string, number>;
  /** Sales of more than was held, oldest first. */
  oversales: Oversale[];
}

/**
 * Cash and quantities held, from every entry in any order. A day counts as a whole, since a
 * contract note doesn't say which of its trades came first.
 */
export function workOutPortfolio(contents: EntryContent[]): WorkedOutPortfolio {
  const byDate = new Map<string, EntryContent[]>();
  for (const content of [...contents].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    byDate.set(content.date, [...(byDate.get(content.date) ?? []), content]);
  }
  const holdings = new Map<string, HeldQuantity>();
  const cashByDate = new Map<string, number>();
  const oversales: Oversale[] = [];
  let cashPaise = 0;

  for (const [date, dayContents] of byDate) {
    const soldToday = new Map<string, number>();
    for (const content of dayContents) {
      cashPaise += cashChangePaise(content);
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
  };
}
