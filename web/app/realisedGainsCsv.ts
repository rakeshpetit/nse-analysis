import { csvText } from "./csv";
import { paiseToText } from "./money";
import { OUTSIDE_SHARES_NOTE, type FinancialYearGains } from "./realisedGains";
import { sumOf } from "./sum";

const HEADER = [
  "Financial year",
  "Symbol",
  "Security ID",
  "Quantity",
  "Bought on",
  "Sold on",
  "Received",
  "Cost",
  "Short-term gain",
  "Long-term gain",
];

export function realisedGainsCsv(years: FinancialYearGains[]): string {
  const rows = years.flatMap(({ financialYear, gains, shortTermPaise, longTermPaise }) => [
    ...gains.map((g) => [
      financialYear,
      g.symbol,
      g.securityId,
      g.quantity,
      g.boughtOn,
      g.soldOn,
      paiseToText(g.receivedPaise),
      paiseToText(g.costPaise),
      g.term === "short" ? paiseToText(g.gainPaise) : undefined,
      g.term === "long" ? paiseToText(g.gainPaise) : undefined,
    ]),
    [
      financialYear,
      "Total",
      undefined,
      undefined,
      undefined,
      undefined,
      paiseToText(sumOf(gains, (g) => g.receivedPaise)),
      paiseToText(sumOf(gains, (g) => g.costPaise)),
      paiseToText(shortTermPaise),
      paiseToText(longTermPaise),
    ],
  ]);
  return csvText([[OUTSIDE_SHARES_NOTE], HEADER, ...rows]);
}
