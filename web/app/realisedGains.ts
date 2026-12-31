import { pendingActions, type CorporateAction } from "./pendingActions";
import { inOrderOfEffect, workOutPortfolio, type EntryContent } from "./portfolio";
import { matchToOldestShares, type CostRules } from "./shareLots";

export const OUTSIDE_SHARES_NOTE =
  "Your demat account also holds shares outside this Portfolio. If it holds more of a company sold here, tax matches the sale to the oldest of those shares in the whole account, and these figures are wrong. File from the tax statement your broker gives you.";

/** Shares sold together that were bought together: a sale of older and newer shares is several of these. */
export interface RealisedGain {
  securityId: string;
  /** Its symbol when it was sold, as on the contract note. */
  symbol: string;
  quantity: number;
  boughtOn: string;
  soldOn: string;
  receivedPaise: number;
  costPaise: number;
  gainPaise: number;
  term: "short" | "long";
}

export interface FinancialYearGains {
  /** E.g. `2026-27`, for April 2026 to March 2027. */
  financialYear: string;
  /** Oldest sale first. */
  gains: RealisedGain[];
  shortTermPaise: number;
  longTermPaise: number;
}

/** From the Income-tax Act, 2025: see "Tax rules" in issues/web/0062-portfolio-realised-gains-by-year.md. */
const TAX_RULES: CostRules = { isChargeCounted: (type) => type !== "stt", bonusShares: "costNothing" };

/** Newest first. */
export function realisedGains(contents: EntryContent[]): FinancialYearGains[] {
  const { sales } = matchToOldestShares(contents, TAX_RULES);
  const years = new Map<string, FinancialYearGains>();
  for (const { date, securityId, symbol, quantity: quantitySold, receivedPaise: saleReceivedPaise, lots } of sales) {
    const financialYear = financialYearOf(date);
    const year = years.get(financialYear) ?? { financialYear, gains: [], shortTermPaise: 0, longTermPaise: 0 };
    years.set(financialYear, year);
    let sharesLeft = quantitySold;
    let paiseLeft = saleReceivedPaise;
    for (const { boughtOn, quantity, costPaise } of lots) {
      const term = isLongTerm(boughtOn, date) ? "long" : "short";
      // Each part is taken from what the ones before it left, so they add up to the sale exactly.
      const receivedPaise = Math.floor((paiseLeft * quantity) / sharesLeft);
      sharesLeft -= quantity;
      paiseLeft -= receivedPaise;
      const gainPaise = receivedPaise - costPaise;
      year.gains.push({ securityId, symbol, quantity, boughtOn, soldOn: date, receivedPaise, costPaise, gainPaise, term });
      year[term === "long" ? "longTermPaise" : "shortTermPaise"] += gainPaise;
    }
  }
  return [...years.values()].reverse();
}

/** Those sold on or after the ex-date of a Corporate Action that isn't recorded, or needs its quantity checked. */
export function symbolsWithUncheckedGains(contents: EntryContent[], actions: CorporateAction[]): string[] {
  const uncheckedFrom = new Map<string, string>();
  const markUnchecked = (securityId: string, exDate: string) => {
    const earlier = uncheckedFrom.get(securityId);
    if (earlier === undefined || exDate < earlier) uncheckedFrom.set(securityId, exDate);
  };
  for (const { type, securityId, exDate } of pendingActions(contents, actions)) {
    // A rights issue changes neither the shares already held nor what they cost.
    if (type !== "rights") markUnchecked(securityId, exDate);
  }
  for (const { content } of workOutPortfolio(contents).outdatedActions) markUnchecked(content.security.securityId, content.date);
  for (const content of inOrderOfEffect(contents)) {
    if (content.kind !== "demerger") continue;
    const from = uncheckedFrom.get(content.security.securityId);
    if (from !== undefined && from <= content.date) markUnchecked(content.received.securityId, content.date);
  }

  const gains = realisedGains(contents).flatMap((year) => year.gains);
  const affected = gains.filter(({ securityId, soldOn }) => {
    const from = uncheckedFrom.get(securityId);
    return from !== undefined && from <= soldOn;
  });
  return [...new Set(affected.map((g) => g.symbol))].sort();
}

/** Exactly twelve months is still short-term. */
function isLongTerm(boughtOn: string, soldOn: string): boolean {
  const anniversary = `${Number(boughtOn.slice(0, 4)) + 1}${boughtOn.slice(4)}`;
  return soldOn > anniversary;
}

function financialYearOf(date: string): string {
  const calendarYear = Number(date.slice(0, 4));
  const firstYear = date.slice(5) >= "04-01" ? calendarYear : calendarYear - 1;
  return `${firstYear}-${String(firstYear + 1).slice(-2)}`;
}
