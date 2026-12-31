/**
 * Real money as whole numbers, so sums are exact: an amount in paise, and a trade's price in
 * ten-thousandths of a rupee because a contract note's average prices have up to four decimals.
 */
const PAISE_DECIMALS = 2;
const TRADE_PRICE_DECIMALS = 4;
const TEN_THOUSANDTHS_PER_PAISA = 100n;

// Bounded so that no value, or sum of values, is too large to be exact in a number.
const RUPEES = /^(\d{1,11}|\d{1,3}(?:,\d{2,3}){0,3},\d{3})(?:\.(\d+))?$/;
const TRADE_PRICE_LIMIT = 10_000_000_000;
const QUANTITY_LIMIT = 10_000_000;

function parseDecimal(text: string, decimals: number): number | null {
  const match = RUPEES.exec(text.trim());
  if (!match) return null;
  const [, whole = "", fraction = ""] = match;
  if (fraction.length > decimals) return null;
  return Number(whole.replaceAll(",", "") + fraction.padEnd(decimals, "0"));
}

function decimalText(units: number, decimals: number): string {
  const digits = String(Math.abs(units)).padStart(decimals + 1, "0");
  return `${units < 0 ? "-" : ""}${digits.slice(0, -decimals)}.${digits.slice(-decimals)}`;
}

/** Rupees as typed, e.g. `1,23,456.50`, in paise; null unless it is a plain amount of zero or more. */
export function parsePaise(text: string): number | null {
  return parseDecimal(text, PAISE_DECIMALS);
}

/** A price in rupees as typed, in ten-thousandths of a rupee; null if it isn't one or is ₹10 lakh or more. */
export function parseTradePrice(text: string): number | null {
  const price = parseDecimal(text, TRADE_PRICE_DECIMALS);
  return price !== null && price < TRADE_PRICE_LIMIT ? price : null;
}

/** A whole number of shares as typed, e.g. `1,000`; null if it isn't one or is 1 crore or more. */
export function parseShareQuantity(text: string): number | null {
  const quantity = parseDecimal(text, 0);
  return quantity !== null && quantity < QUANTITY_LIMIT ? quantity : null;
}

export function paiseToText(paise: number): string {
  return decimalText(paise, PAISE_DECIMALS);
}

export function tradePriceToText(priceTenThousandths: number): string {
  return decimalText(priceTenThousandths, TRADE_PRICE_DECIMALS).replace(/0{1,2}$/, "");
}

export function tradeValuePaise(quantity: number, priceTenThousandths: number): number {
  const value = BigInt(quantity) * BigInt(priceTenThousandths);
  return Number((value + TEN_THOUSANDTHS_PER_PAISA / 2n) / TEN_THOUSANDTHS_PER_PAISA);
}

const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: PAISE_DECIMALS,
  maximumFractionDigits: TRADE_PRICE_DECIMALS,
});

/** An amount to the paisa, e.g. `₹1,23,456.07`, `-₹0.29`. */
export function formatPaise(paise: number): string {
  return rupees.format(paise / 10 ** PAISE_DECIMALS);
}

/** A trade price with two to four decimals, e.g. `₹1,234.5678`. */
export function formatPriceTenThousandths(priceTenThousandths: number): string {
  return rupees.format(priceTenThousandths / 10 ** TRADE_PRICE_DECIMALS);
}
