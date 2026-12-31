import { describe, expect, it } from "vitest";
import { parseTradePrice } from "../app/money";
import { cashChangePaise, splitDayCharges, workOutPortfolio, type EntryContent, type Trade } from "../app/portfolio";

function trade(side: Trade["side"], symbol: string, quantity: number, price: string): Trade {
  return { side, securityId: `id_${symbol}`, symbol, quantity, priceTenThousandths: parseTradePrice(price)! };
}
const day = (date: string, ...trades: Trade[]): EntryContent => ({ kind: "trades", date, trades, charges: {} });
const added = (date: string, rupees: number): EntryContent => ({
  kind: "cash",
  date,
  direction: "added",
  amountPaise: rupees * 100,
});

describe("splitDayCharges", () => {
  it("splits each charge by value, adding up to the paisa", () => {
    // Values ₹100, ₹100 and ₹100: a 10 paise charge can't be split evenly.
    const trades = [trade("buy", "A", 1, "100"), trade("buy", "B", 2, "50"), trade("sell", "C", 4, "25")];

    const split = splitDayCharges(trades, { stt: 10, stampDuty: 2 });

    expect(split).toEqual([
      { stt: 4, stampDuty: 1 },
      { stt: 3, stampDuty: 1 },
      { stt: 3, stampDuty: 0 },
    ]);
  });

  it("gives a bigger trade a bigger part", () => {
    const trades = [trade("buy", "A", 1, "900"), trade("buy", "B", 1, "100")];

    expect(splitDayCharges(trades, { brokerage: 2_000 })).toEqual([{ brokerage: 1_800 }, { brokerage: 200 }]);
  });

  it("gives the odd paisa to the trade with the most left over", () => {
    // 7 paise over 1:2 is 2.33 and 4.67.
    const trades = [trade("buy", "A", 1, "100"), trade("buy", "B", 1, "200")];

    expect(splitDayCharges(trades, { cgst: 7 })).toEqual([{ cgst: 2 }, { cgst: 5 }]);
  });
});

describe("cashChangePaise", () => {
  it("is what a contract note calls the net amount: sales less purchases less every charge", () => {
    const content: EntryContent = {
      kind: "trades",
      date: "2026-12-01",
      trades: [trade("buy", "A", 10, "150.25"), trade("sell", "B", 5, "100")],
      charges: { stt: 200, stampDuty: 15, sebi: 1 },
    };

    expect(cashChangePaise(content)).toBe(-100_466); // 500 − 1502.50 − 2.16
  });
});

describe("workOutPortfolio", () => {
  it("works out cash and quantities from every kind of entry", () => {
    const portfolio = workOutPortfolio([
      added("2026-12-01", 10_000),
      day("2026-12-02", trade("buy", "A", 10, "100"), trade("buy", "B", 5, "200")),
      day("2026-12-03", trade("sell", "A", 4, "110")),
      { kind: "charge", date: "2026-12-04", chargeType: "dp", amountPaise: 1_534, security: null },
      { kind: "cash", date: "2026-12-05", direction: "withdrawn", amountPaise: 100_000 },
    ]);

    expect(portfolio.cashPaise).toBe(742_466); // 10000 − 2000 + 440 − 15.34 − 1000
    expect(portfolio.held).toEqual([
      { securityId: "id_A", symbol: "A", quantity: 6 },
      { securityId: "id_B", symbol: "B", quantity: 5 },
    ]);
  });

  it("leaves out a Security that was sold completely", () => {
    const { held } = workOutPortfolio([
      day("2026-12-01", trade("buy", "A", 10, "100")),
      day("2026-12-02", trade("sell", "A", 10, "100")),
    ]);

    expect(held).toEqual([]);
  });

  it("goes by date, whatever order the entries were made in", () => {
    const { oversales, cashByDate } = workOutPortfolio([
      day("2026-12-05", trade("sell", "A", 10, "100")),
      day("2026-12-02", trade("buy", "A", 10, "100")),
      added("2026-12-01", 5_000),
    ]);

    expect(oversales).toEqual([]);
    expect([...cashByDate]).toEqual([
      ["2026-12-01", 500_000],
      ["2026-12-02", 400_000],
      ["2026-12-05", 500_000],
    ]);
  });

  it("finds a sale of more than was held on its date, even if more was bought later", () => {
    const { oversales } = workOutPortfolio([
      day("2026-12-01", trade("buy", "A", 5, "100")),
      day("2026-12-02", trade("sell", "A", 8, "100")),
      day("2026-12-03", trade("buy", "A", 10, "100")),
    ]);

    expect(oversales).toEqual([{ date: "2026-12-02", symbol: "A", sold: 8, available: 5 }]);
  });

  it("counts shares bought the same day as held", () => {
    const { oversales } = workOutPortfolio([
      day("2026-12-01", trade("sell", "A", 10, "101"), trade("buy", "A", 10, "100")),
    ]);

    expect(oversales).toEqual([]);
  });

  it("follows a Security through a change of symbol, showing the latest", () => {
    const { held } = workOutPortfolio([
      day("2026-12-05", { ...trade("buy", "NEW", 5, "10"), securityId: "id_1" }),
      day("2026-12-01", { ...trade("buy", "OLD", 5, "10"), securityId: "id_1" }),
    ]);

    expect(held).toEqual([{ securityId: "id_1", symbol: "NEW", quantity: 10 }]);
  });

  it("judges cash at the end of a day, so money added the same day counts", () => {
    const { cashByDate } = workOutPortfolio([
      day("2026-12-01", trade("buy", "A", 1, "100")),
      added("2026-12-01", 100),
      day("2026-12-02", trade("buy", "A", 1, "0.50")),
    ]);

    expect([...cashByDate]).toEqual([
      ["2026-12-01", 0],
      ["2026-12-02", -50],
    ]);
  });
});
