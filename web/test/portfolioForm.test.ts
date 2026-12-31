import { describe, expect, it } from "vitest";
import { parseEntryForm } from "../app/portfolioForm";

const context = {
  today: "2026-12-31",
  findSecurityId: async (symbol: string, date: string) =>
    symbol === "NEW" && date < "2026-11-10" ? null : ({ INFY: "id_1", TCS: "id_2", NEW: "id_3" }[symbol] ?? null),
  heldBefore: (securityId: string) => (securityId === "id_1" ? 100 : 0),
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

describe("a dividend", () => {
  it("needs a Security and an amount", async () => {
    expect(await parseEntryForm("dividend", form([["date", "2026-12-01"], ["symbol", "infy"], ["amount", "250.50"]]), context)).toEqual({
      content: { kind: "dividend", date: "2026-12-01", security: { securityId: "id_1", symbol: "INFY" }, amountPaise: 25_050 },
    });
    expect(await parseEntryForm("dividend", form([["date", "2026-12-01"]]), context)).toEqual({
      errors: ["Enter a symbol", "The amount must be above zero, in rupees with at most 2 decimals"],
    });
  });
});

describe("a split, bonus or consolidation", () => {
  const read = (changeType: string, quantityAfter: string, more: [string, string][] = []) =>
    parseEntryForm(
      "shareChange",
      form([["date", "2026-12-01"], ["symbol", "INFY"], ["changeType", changeType], ["quantityAfter", quantityAfter], ...more]),
      context,
    );

  it("is recorded for the shares held before it", async () => {
    expect(await read("bonus", "110", [["fractionAmount", "75.5"], ["shownHeld", "100"]])).toEqual({
      content: {
        kind: "shareChange",
        date: "2026-12-01",
        security: { securityId: "id_1", symbol: "INFY" },
        changeType: "bonus",
        quantityBefore: 100,
        quantityAfter: 110,
        fractionPaise: 7_550,
      },
    });
  });

  it("can say when a bonus was allotted", async () => {
    expect(await read("bonus", "110", [["allottedOn", "2026-12-02"]])).toMatchObject({ content: { allottedOn: "2026-12-02" } });
  });

  it.each([
    ["bonus", "2026-11-30", "Bonus shares can’t be allotted before the ex-date"],
    ["bonus", "2099-01-01", "The allotment date is in the future"],
    ["bonus", "soon", "The allotment date must be a date"],
    ["split", "2026-12-02", "Only a bonus has an allotment date"],
  ])("refuses a %s allotted on %s", async (type, allottedOn, error) => {
    expect(await read(type, "110", [["allottedOn", allottedOn]])).toEqual({ errors: [error] });
  });

  it("is refused when the page showed another number of shares held, unless that was for another date", async () => {
    expect(await read("bonus", "300", [["shownHeld", "150"], ["shownHeldFor", "INFY 2026-12-01"]])).toEqual({
      errors: [
        "100 INFY were held before the ex-date, not 150: open this again from the Portfolio page and check the quantity",
      ],
    });
    expect(await read("bonus", "300", [["shownHeld", "150"], ["shownHeldFor", "INFY 2026-11-30"]])).toHaveProperty("content");
  });

  it.each([
    ["split", "50", "A split can’t turn 100 shares into 50"],
    ["consolidation", "200", "A consolidation can’t turn 100 shares into 200"],
    ["rights", "200", "Choose a split, bonus or consolidation"],
    ["bonus", "0", "The new quantity must be a whole number of shares. If none are left, enter a sale for the cash you got and take out the same amount, as it went to your bank"],
  ])("explains a %s to %s", async (type, quantity, error) => {
    expect(await read(type, quantity)).toEqual({ errors: [error] });
  });
});

describe("a demerger", () => {
  const FIELDS = { date: "2026-12-01", symbol: "INFY", receivedSymbol: "NEW", quantityReceived: "50", costMovedPct: "4.68" };
  const read = (changed: Partial<typeof FIELDS> = {}) =>
    parseEntryForm("demerger", form(Object.entries({ ...FIELDS, ...changed })), context);

  it("needs both Securities, the shares received and the part of the cost that moves", async () => {
    expect(await read()).toEqual({
      content: {
        kind: "demerger",
        date: "2026-12-01",
        security: { securityId: "id_1", symbol: "INFY" },
        received: { securityId: "id_3", symbol: "NEW" },
        quantityBefore: 100,
        quantityReceived: 50,
        costMovedPctTenThousandths: 46_800,
        fractionPaise: 0,
      },
    });
  });

  it.each([
    [{ receivedSymbol: "INFY" }, "The shares received must be of another Security"],
    [{ quantityReceived: "" }, "The shares received must be a whole number. If you got only cash, enter it as a dividend"],
    [{ costMovedPct: "100" }, "The part of the cost that moves must be above 0% and below 100%, with at most 4 decimals"],
    [{ costMovedPct: "0" }, "The part of the cost that moves must be above 0% and below 100%, with at most 4 decimals"],
  ])("explains %o", async (changed, error) => {
    expect(await read(changed)).toEqual({ errors: [error] });
  });
});
