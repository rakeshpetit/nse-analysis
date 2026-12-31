import { localDateAndTime } from "./dates";

const crore = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const price = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Market Cap in ₹ crore with Indian digit grouping, e.g. `18,07,135 Cr`. */
export function formatCrore(value: number): string {
  return `${crore.format(value)} Cr`;
}

/** Median Turnover in ₹ crore, to two decimals since the smallest are about 1. */
export function formatTurnover(value: number): string {
  return `${price.format(value)} Cr`;
}

/** A price in rupees with two decimals and Indian digit grouping, e.g. `1,234.50`. */
export function formatPrice(value: number): string {
  return price.format(value);
}

/** Which way a change reads once rounded to the two decimals shown: a `0.00%` is flat. */
export function changeDirection(pct: number | null): "up" | "down" | "flat" {
  if (pct === null) return "flat";
  const shown = Number(pct.toFixed(2));
  return shown > 0 ? "up" : shown < 0 ? "down" : "flat";
}

/** A signed percentage with two decimals, e.g. `+1.25%`, `-0.40%`; a dash when unknown. */
export function formatChange(pct: number | null): string {
  if (pct === null) return "–";
  const sign = changeDirection(pct) === "up" ? "+" : "";
  return `${sign}${pct.toFixed(2)}%`;
}

const quantity = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

/** A share quantity with Indian digit grouping, e.g. `12,34,567`. */
export function formatQuantity(value: number): string {
  return quantity.format(value);
}

const heldQuantity = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

/** A quantity that a rights issue or demerger may have left with a fraction, e.g. `1,234.56`. */
export function formatHeldQuantity(value: number): string {
  return heldQuantity.format(value);
}

/** Whole rupees with Indian digit grouping, e.g. `₹20,00,000`, `-₹1,500`. */
export function formatRupees(value: number): string {
  const rounded = Math.round(value);
  return `${rounded < 0 ? "-" : ""}₹${quantity.format(Math.abs(rounded))}`;
}

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** A Trading Day (YYYY-MM-DD) as `12 Nov 2026`. */
export function formatDay(date: string): string {
  return day.format(new Date(date));
}

const month = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** The month of a Trading Day (YYYY-MM-DD) as `November 2026`. */
export function formatMonth(date: string): string {
  return month.format(new Date(date));
}

/** A percentage with two decimals, e.g. `23.45%`. */
export function formatPercent(value: number): string {
  return `${value.toFixed(2)}%`;
}

/** A ratio with two decimals; a dash when unknown. */
export function formatRatio(value: number | null): string {
  return value === null ? "–" : value.toFixed(2);
}

export function formatPositiveDays(value: number | null): string {
  return value === null ? "–" : `${value.toFixed(1)}%`;
}

/** A moment on this machine's clock, so call it on the server: `12 Nov 2026, 18:30`. */
export function formatLocalTime(timestamp: string): string {
  const { date, time } = localDateAndTime(new Date(timestamp));
  return `${formatDay(date)}, ${time}`;
}
