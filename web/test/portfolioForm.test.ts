import { describe, expect, it } from "vitest";
import { parseEntryForm } from "../app/portfolioForm";

const context = {
  today: "2026-12-31",
  findSecurityId: async (symbol: string, date: string) =>
    symbol === "NEW" && date < "2026-11-10" ? null : ({ INFY: "id_1", TCS: "id_2", NEW: "id_3" }[symbol] ?? null),
};
function form(fields: [string, string][]): FormData {
  const data = new FormData();
  for (const [name, value] of fields) data.append(name, value);
  return data;
}
const tradeRow = (side: string, symbol: string, quantity: string, price: string): [string, string][] => [
  ["side", side],
  ["symbol", symbol],
  ["quantity", quantity],
  ["price", price],
];
const EMPTY_ROW = tradeRow("buy", "", "", "");

describe("a day's trades", () => {
  it("reads several trades and one set of charges, skipping empty rows and charges", async () => {
    const data = form([
      ["date", "2026-12-01"],
      ...tradeRow("buy", "infy ", "1,000", "1,512.3456"),
      ...EMPTY_ROW,
      ...tradeRow("sell", "TCS", "5", "3000"),
      ["charge.brokerage", "0.01"],
      ["charge.stt", "16.00"],
      ["charge.clearing", ""],
      ["charge.igst", "0"],
    ]);

    expect(await parseEntryForm("trades", data, context)).toEqual({
      content: {
        kind: "trades",
        date: "2026-12-01",
        trades: [
          { side: "buy", securityId: "id_1", symbol: "INFY", quantity: 1000, priceTenThousandths: 15_123_456 },
          { side: "sell", securityId: "id_2", symbol: "TCS", quantity: 5, priceTenThousandths: 30_000_000 },
        ],
        charges: { brokerage: 1, stt: 1600 },
      },
    });
  });

  it("needs at least one trade", async () => {
    expect(await parseEntryForm("trades", form([["date", "2026-12-01"], ...EMPTY_ROW]), context)).toEqual({
      errors: ["Enter at least one trade"],
    });
  });

  it("says what is wrong with each row", async () => {
    const data = form([
      ["date", "2026-11-01"],
      ...tradeRow("buy", "NEW", "10", "5"),
      ...tradeRow("buy", "INFY", "1.5", "0"),
      ...tradeRow("buy", "", "1", "2"),
      ["charge.stt", "-1"],
    ]);

    expect(await parseEntryForm("trades", data, context)).toEqual({
      errors: [
        "Trade 1: no Security had the symbol NEW on 1 Nov 2026",
        "Trade 2: the quantity must be a whole number of shares",
        "Trade 2: the price must be above zero, with at most 4 decimals",
        "Trade 3: enter a symbol",
        "Securities transaction tax must be an amount in rupees, with at most 2 decimals",
      ],
    });
  });
});

describe("dates", () => {
  it.each(["", "2026-02-30", "yesterday"])("refuses %j", async (date) => {
    const data = form([["date", date], ["direction", "added"], ["amount", "1"]]);
    expect(await parseEntryForm("cash", data, context)).toEqual({ errors: ["Enter a date"] });
  });

  it("refuses a mistyped year", async () => {
    const data = form([["date", "0206-12-01"], ["direction", "added"], ["amount", "1"]]);
    expect(await parseEntryForm("cash", data, context)).toEqual({
      errors: ["The date is before 2000: check the year"],
    });
  });

  it("refuses one that hasn't happened yet", async () => {
    const data = form([["date", "2027-01-01"], ["direction", "added"], ["amount", "1"]]);
    expect(await parseEntryForm("cash", data, context)).toEqual({ errors: ["The date is in the future"] });
  });
});

describe("other charges", () => {
  it("reads one with a Security, and one without", async () => {
    const fields: [string, string][] = [["date", "2026-12-01"], ["chargeType", "dp"], ["amount", "15.34"]];
    const content = { kind: "charge", date: "2026-12-01", chargeType: "dp", amountPaise: 1534 };

    expect(await parseEntryForm("charge", form([...fields, ["symbol", "TCS"]]), context)).toEqual({
      content: { ...content, security: { securityId: "id_2", symbol: "TCS" } },
    });
    expect(await parseEntryForm("charge", form([...fields, ["symbol", ""]]), context)).toEqual({
      content: { ...content, security: null },
    });
  });

  it("refuses an unknown type, symbol and amount", async () => {
    const data = form([["date", "2026-12-01"], ["chargeType", "x"], ["amount", "0"], ["symbol", "NOPE"]]);
    expect(await parseEntryForm("charge", data, context)).toEqual({
      errors: [
        "Choose a type of charge",
        "The amount must be above zero, in rupees with at most 2 decimals",
        "No Security had the symbol NOPE on 1 Dec 2026",
      ],
    });
  });
});

describe("cash", () => {
  it("reads money added and withdrawn", async () => {
    for (const direction of ["added", "withdrawn"]) {
      const data = form([["date", "2026-12-31"], ["direction", direction], ["amount", "5,00,000"]]);
      expect(await parseEntryForm("cash", data, context)).toEqual({
        content: { kind: "cash", date: "2026-12-31", direction, amountPaise: 50_000_000 },
      });
    }
  });

  it("refuses an unknown direction", async () => {
    const data = form([["date", "2026-12-31"], ["direction", ""], ["amount", "1"]]);
    expect(await parseEntryForm("cash", data, context)).toEqual({ errors: ["Choose added or taken out"] });
  });
});
