import { isCalendarDate } from "./dates";
import { formatDay, formatQuantity } from "./format";
import { parsePaise, parsePartialPercent, parseTradePrice, parseShareQuantity } from "./money";
import {
  CORPORATE_ACTIONS,
  corporateActionLabel,
  DAY_CHARGES,
  SEPARATE_CHARGES,
  SHARE_CHANGES,
  type CorporateActionType,
  type DayCharges,
  type DayChargeType,
  type EntryContent,
  type EntryKind,
  type PickedSecurity,
  type ShareChangeType,
  type Trade,
} from "./portfolio";

export const ENTRY_KINDS = [
  "trades",
  "charge",
  "cash",
  "dividend",
  "shareChange",
  "demerger",
  "dismissedAction",
] as const satisfies EntryKind[];

// Catches a mistyped year, which would count as cash or shares held ever since.
const EARLIEST_ENTRY_DATE = "2000-01-01";

export function dayChargeField(type: DayChargeType): string {
  return `charge.${type}`;
}

interface FormContext {
  /** YYYY-MM-DD. */
  today: string;
  findSecurityId(symbol: string, date: string): Promise<string | null>;
  /** How many shares a Corporate Action with this ex-date changes. */
  heldBefore(securityId: string, exDate: string, type: CorporateActionType): number;
}

export type ParsedEntry = { content: EntryContent } | { errors: string[] };

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const texts = (form: FormData, name: string) => form.getAll(name).map((value) => String(value).trim());

export async function parseEntryForm(kind: EntryKind, form: FormData, context: FormContext): Promise<ParsedEntry> {
  const date = text(form, "date");
  // Without a date there is no telling which Security a symbol meant.
  if (!isCalendarDate(date)) return { errors: ["Enter a date"] };
  if (date < EARLIEST_ENTRY_DATE) return { errors: ["The date is before 2000: check the year"] };
  if (date > context.today) return { errors: ["The date is in the future"] };

  const errors: string[] = [];
  const findSecurity = async (typed: string): Promise<PickedSecurity | string> => {
    const symbol = typed.toUpperCase();
    const securityId = await context.findSecurityId(symbol, date);
    return securityId === null
      ? `no Security had the symbol ${symbol} on ${formatDay(date)}`
      : { securityId, symbol };
  };
  const readAmount = (): number => {
    const amountPaise = parsePaise(text(form, "amount"));
    if (!amountPaise) errors.push("The amount must be above zero, in rupees with at most 2 decimals");
    return amountPaise ?? 0;
  };

  const readSecurity = async (field: string, ask: string): Promise<PickedSecurity | null> => {
    const symbol = text(form, field);
    const security = symbol === "" ? ask : await findSecurity(symbol);
    if (typeof security !== "string") return security;
    errors.push(security[0]!.toUpperCase() + security.slice(1));
    return null;
  };
  const readFractionPaise = (): number => {
    const typed = text(form, "fractionAmount");
    const paise = typed === "" ? 0 : parsePaise(typed);
    if (paise === null) errors.push("The cash for a fraction must be in rupees, with at most 2 decimals");
    return paise ?? 0;
  };

  let content: EntryContent;
  switch (kind) {
    case "trades": {
      const trades = await readTrades(form, findSecurity, errors);
      const charges = readDayCharges(form, errors);
      content = { kind, date, trades, charges };
      break;
    }
    case "charge": {
      const chargeType = SEPARATE_CHARGES.find((c) => c.type === text(form, "chargeType"))?.type;
      if (!chargeType) errors.push("Choose a type of charge");
      const amountPaise = readAmount();
      const symbol = text(form, "symbol");
      const security = symbol === "" ? null : await findSecurity(symbol);
      if (typeof security === "string") errors.push(security[0]!.toUpperCase() + security.slice(1));
      if (!chargeType || typeof security === "string") return { errors };
      content = { kind, date, chargeType, amountPaise, security };
      break;
    }
    case "cash": {
      const direction = text(form, "direction");
      const amountPaise = readAmount();
      if (direction !== "added" && direction !== "withdrawn") {
        return { errors: ["Choose added or taken out", ...errors] };
      }
      content = { kind, date, direction, amountPaise };
      break;
    }
    case "dividend": {
      const security = await readSecurity("symbol", "enter a symbol");
      const amountPaise = readAmount();
      if (!security) return { errors };
      content = { kind, date, security, amountPaise };
      break;
    }
    case "shareChange": {
      const security = await readSecurity("symbol", "enter a symbol");
      const changeType = SHARE_CHANGES.find((c) => c.type === text(form, "changeType"))?.type;
      if (!changeType) errors.push("Choose a split, bonus or consolidation");
      const quantityAfter = parseShareQuantity(text(form, "quantityAfter"));
      if (!quantityAfter) {
        errors.push("The new quantity must be a whole number of shares. If none are left, enter a sale for the cash you got and take out the same amount, as it went to your bank");
      }
      const fractionPaise = readFractionPaise();
      const allottedOn = text(form, "allottedOn");
      const dateProblem = allottedOn !== "" && changeType && allotmentProblem(changeType, allottedOn, date, context.today);
      if (dateProblem) errors.push(dateProblem);
      if (!security || !changeType || !quantityAfter) return { errors };
      const quantityBefore = context.heldBefore(security.securityId, date, changeType);
      const problem =
        heldProblem(form, security.symbol, quantityBefore) ?? shareChangeProblem(changeType, quantityBefore, quantityAfter);
      if (problem) errors.push(problem);
      content = { kind, date, security, changeType, quantityBefore, quantityAfter, fractionPaise };
      if (allottedOn !== "") content.allottedOn = allottedOn;
      break;
    }
    case "demerger": {
      const security = await readSecurity("symbol", "enter the symbol of the company that demerged");
      const received = await readSecurity("receivedSymbol", "enter the symbol of the shares you received");
      if (security && security.securityId === received?.securityId) {
        errors.push("The shares received must be of another Security");
      }
      const quantityReceived = parseShareQuantity(text(form, "quantityReceived"));
      if (!quantityReceived) errors.push("The shares received must be a whole number. If you got only cash, enter it as a dividend");
      const costMovedPctTenThousandths = parsePartialPercent(text(form, "costMovedPct"));
      if (!costMovedPctTenThousandths) {
        errors.push("The part of the cost that moves must be above 0% and below 100%, with at most 4 decimals");
      }
      const fractionPaise = readFractionPaise();
      if (!security || !received || !quantityReceived || !costMovedPctTenThousandths) return { errors };
      const quantityBefore = context.heldBefore(security.securityId, date, "demerger");
      const problem = heldProblem(form, security.symbol, quantityBefore);
      if (problem) errors.push(problem);
      content = { kind, date, security, received, quantityBefore, quantityReceived, costMovedPctTenThousandths, fractionPaise };
      break;
    }
    case "dismissedAction": {
      const security = await readSecurity("symbol", "enter a symbol");
      const actionType = CORPORATE_ACTIONS.find((a) => a.type === text(form, "actionType"))?.type;
      if (!actionType) errors.push("Choose a type of Corporate Action");
      if (!security || !actionType) return { errors };
      content = { kind, date, security, actionType };
      break;
    }
  }
  return errors.length > 0 ? { errors } : { content };
}

/** Which Holding a page's `shownHeld` was about, as the owner may then type another date or symbol. */
export function shownHeldFor(date: string, symbol: string): string {
  return `${symbol.toUpperCase()} ${date}`;
}

function heldProblem(form: FormData, symbol: string, held: number): string | null {
  if (held <= 0) return `No ${symbol} were held before the ex-date`;
  const shownHeld = text(form, "shownHeld");
  if (shownHeld === "" || Number(shownHeld) === held) return null;
  if (text(form, "shownHeldFor") !== shownHeldFor(text(form, "date"), symbol)) return null;
  return `${formatQuantity(held)} ${symbol} were held before the ex-date, not ${formatQuantity(Number(shownHeld))}: open this again from the Portfolio page and check the quantity`;
}

function shareChangeProblem(changeType: ShareChangeType, before: number, after: number): string | null {
  const type = corporateActionLabel(changeType).toLowerCase();
  if (changeType === "consolidation" ? after > before : after < before) {
    return `A ${type} can’t turn ${formatQuantity(before)} shares into ${formatQuantity(after)}`;
  }
  return null;
}

function allotmentProblem(changeType: ShareChangeType, allottedOn: string, exDate: string, today: string): string | null {
  if (changeType !== "bonus") return "Only a bonus has an allotment date";
  if (!isCalendarDate(allottedOn)) return "The allotment date must be a date";
  if (allottedOn < exDate) return "Bonus shares can’t be allotted before the ex-date";
  if (allottedOn > today) return "The allotment date is in the future";
  return null;
}

async function readTrades(
  form: FormData,
  findSecurity: (symbol: string) => Promise<PickedSecurity | string>,
  errors: string[],
): Promise<Trade[]> {
  const [sides, symbols, quantities, prices] = ["side", "symbol", "quantity", "price"].map((name) => texts(form, name)) as
    [string[], string[], string[], string[]];
  const trades: Trade[] = [];
  let isEmpty = true;

  for (const [i, symbol] of symbols.entries()) {
    const quantityText = quantities[i] ?? "";
    const priceText = prices[i] ?? "";
    if (symbol === "" && quantityText === "" && priceText === "") continue;
    isEmpty = false;

    const side = sides[i];
    const security = symbol === "" ? "enter a symbol" : await findSecurity(symbol);
    const quantity = parseShareQuantity(quantityText);
    const priceTenThousandths = parseTradePrice(priceText);
    const isSide = side === "buy" || side === "sell";
    const problems = [
      !isSide && "choose bought or sold",
      typeof security === "string" && security,
      !quantity && "the quantity must be a whole number of shares",
      !priceTenThousandths && "the price must be above zero, with at most 4 decimals",
    ].filter((problem) => problem !== false);
    errors.push(...problems.map((problem) => `Trade ${i + 1}: ${problem}`));
    if (isSide && typeof security !== "string" && quantity && priceTenThousandths) {
      trades.push({ side, ...security, quantity, priceTenThousandths });
    }
  }
  if (isEmpty) errors.push("Enter at least one trade");
  return trades;
}

function readDayCharges(form: FormData, errors: string[]): DayCharges {
  const charges: DayCharges = {};
  for (const { type, label } of DAY_CHARGES) {
    const typed = text(form, dayChargeField(type));
    if (typed === "") continue;
    const paise = parsePaise(typed);
    if (paise === null) errors.push(`${label} must be an amount in rupees, with at most 2 decimals`);
    else if (paise > 0) charges[type] = paise;
  }
  return charges;
}
