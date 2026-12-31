import { paiseToText, tradePriceToText, tradeValuePaise } from "./money";
import {
  cashChangePaise,
  DAY_CHARGES,
  entryLabel,
  entryPaidToBankPaise,
  splitDayCharges,
  TRADE_SIDE_LABELS,
  type DayCharges,
  type EntryContent,
} from "./portfolio";
import type { Entry } from "./portfolioFile.server";

interface CsvRow {
  what: string;
  symbol?: string;
  securityId?: string;
  quantity?: number;
  price?: string;
  valuePaise?: number;
  charges?: DayCharges;
  paidToBankPaise?: number;
  cashChangePaise: number;
}

const HEADER = [
  "Entry",
  "Date",
  "What",
  "Symbol",
  "Security ID",
  "Quantity",
  "Price",
  "Value",
  ...DAY_CHARGES.map((c) => c.label),
  "Paid to your bank",
  "Cash in or out",
];

/**
 * Every entry, oldest first, for a spreadsheet: a row for each trade, with its share of the day's
 * charges, and one for each other entry. The last column adds up to the Portfolio's cash.
 */
export function portfolioCsv(entries: Entry[]): string {
  const oldestFirst = [...entries].sort((a, b) => a.content.date.localeCompare(b.content.date) || a.id - b.id);
  const lines = oldestFirst.flatMap(({ id, content }) =>
    rowsOf(content).map((row) => [
      id,
      content.date,
      row.what,
      row.symbol,
      row.securityId,
      row.quantity,
      row.price,
      optionalPaise(row.valuePaise),
      ...DAY_CHARGES.map(({ type }) => optionalPaise(row.charges?.[type])),
      optionalPaise(row.paidToBankPaise),
      paiseToText(row.cashChangePaise),
    ]),
  );
  return [HEADER, ...lines].map((cells) => `${cells.map(csvCell).join(",")}\r\n`).join("");
}

function rowsOf(content: EntryContent): CsvRow[] {
  switch (content.kind) {
    case "cash":
      return [{ what: entryLabel(content), cashChangePaise: cashChangePaise(content) }];
    case "charge":
      return [
        {
          what: entryLabel(content),
          symbol: content.security?.symbol,
          securityId: content.security?.securityId,
          cashChangePaise: cashChangePaise(content),
        },
      ];
    case "dividend":
    case "shareChange":
    case "demerger":
    case "dismissedAction":
      return [
        {
          what: entryLabel(content),
          symbol: content.security.symbol,
          securityId: content.security.securityId,
          paidToBankPaise: entryPaidToBankPaise(content) || undefined,
          cashChangePaise: cashChangePaise(content),
        },
      ];
    case "trades": {
      const split = splitDayCharges(content.trades, content.charges);
      return content.trades.map((trade, i) => ({
        what: TRADE_SIDE_LABELS[trade.side],
        symbol: trade.symbol,
        securityId: trade.securityId,
        quantity: trade.quantity,
        price: tradePriceToText(trade.priceTenThousandths),
        valuePaise: tradeValuePaise(trade.quantity, trade.priceTenThousandths),
        charges: split[i],
        cashChangePaise: cashChangePaise({ ...content, trades: [trade], charges: split[i]! }),
      }));
    }
  }
}

function optionalPaise(paise: number | undefined): string | undefined {
  return paise === undefined ? undefined : paiseToText(paise);
}

function csvCell(value: string | number | undefined): string {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
