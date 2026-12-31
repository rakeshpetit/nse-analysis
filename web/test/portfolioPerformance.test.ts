import { describe, expect, it } from "vitest";
import { parseTradePrice } from "../app/money";
import type { DayCharges, EntryContent, Trade } from "../app/portfolio";
import { portfolioPerformance, type PortfolioMarket } from "../app/portfolioPerformance";
import { demerger, shareChange } from "./portfolioFixtures";

function trade(side: Trade["side"], symbol: string, quantity: number, price: string): Trade {
  return { side, securityId: `id_${symbol}`, symbol, quantity, priceTenThousandths: parseTradePrice(price)! };
}
const day = (date: string, trades: Trade[], charges: DayCharges = {}): EntryContent => ({
  kind: "trades",
  date,
  trades,
  charges,
});
const cash = (date: string, rupees: number): EntryContent => ({
  kind: "cash",
  date,
  direction: rupees > 0 ? "added" : "withdrawn",
  amountPaise: Math.abs(rupees) * 100,
});
const charge = (date: string, chargeType: "dp" | "account", amountPaise: number): EntryContent => ({
  kind: "charge",
  date,
  chargeType,
  amountPaise,
  security: null,
});

const PRICE_DATE = "2026-12-30";
/** `closes` are in rupees; one with a date of its own is stale. */
function market(
  closes: Record<string, number | { date: string; close: number }>,
  benchmark: Record<string, number> = {},
): PortfolioMarket {
  return {
    priceDate: PRICE_DATE,
    securities: new Map(
      Object.entries(closes).map(([symbol, close]) => [
        `id_${symbol}`,
        { symbol, name: `${symbol} Limited`, lastClose: typeof close === "number" ? { date: PRICE_DATE, close } : close },
      ]),
    ),
    benchmark: new Map(Object.entries(benchmark)),
  };
}

describe("Holdings", () => {
  it("cost what was paid for them, charges included, and are valued at the latest close", () => {
    const { held, valuePaise, cashPaise, profitPaise } = portfolioPerformance(
      [cash("2026-12-01", 10_000), day("2026-12-02", [trade("buy", "A", 10, "100")], { stt: 1_000 })],
      market({ A: 120.5 }),
    );

    expect(held).toEqual([
      {
        securityId: "id_A",
        symbol: "A",
        name: "A Limited",
        isInDatabase: true,
        quantity: 10,
        costPaise: 101_000,
        lastClose: { date: PRICE_DATE, close: 120.5 },
        isStale: false,
        isCloseBeforeShareChange: false,
        valuePaise: 120_500,
        gainPaise: 19_500,
        gainPct: expect.closeTo(19.3069, 3),
        sharePct: expect.closeTo(11.8195, 3), // 1205 of 10195
      },
    ]);
    expect({ valuePaise, cashPaise, profitPaise }).toEqual({
      valuePaise: 1_019_500,
      cashPaise: 899_000,
      profitPaise: 19_500,
    });
  });

  it("average the cost of a Holding bought twice", () => {
    const { held } = portfolioPerformance(
      [day("2026-12-02", [trade("buy", "A", 10, "100")]), day("2026-12-09", [trade("buy", "A", 30, "200")])],
      market({ A: 200 }),
    );

    expect(held).toMatchObject([{ quantity: 40, costPaise: 700_000, gainPaise: 100_000 }]);
  });

  it("are listed with the largest first", () => {
    const { held } = portfolioPerformance(
      [day("2026-12-02", [trade("buy", "A", 1, "100"), trade("buy", "B", 1, "100")])],
      market({ A: 90, B: 110 }),
    );

    expect(held.map((h) => h.symbol)).toEqual(["B", "A"]);
  });

  it("with no close on the price date are valued at their own last one and marked", () => {
    const { held } = portfolioPerformance(
      [day("2026-12-02", [trade("buy", "A", 10, "100")])],
      market({ A: { date: "2026-12-10", close: 90 } }),
    );

    expect(held).toMatchObject([{ isStale: true, lastClose: { date: "2026-12-10" }, valuePaise: 90_000 }]);
  });

  it("with no close at all are counted at cost, with no gain claimed", () => {
    const result = portfolioPerformance(
      [cash("2026-12-01", 1_000), day("2026-12-02", [trade("buy", "A", 10, "100")], { stt: 100 })],
      market({}),
    );

    expect(result.held).toMatchObject([
      { symbol: "A", isInDatabase: false, lastClose: null, valuePaise: 100_100, gainPaise: null, gainPct: null },
    ]);
    expect(result).toMatchObject({ valuePaise: 100_000, profitPaise: 0, unrealisedPaise: 0 });
  });
});

describe("sales", () => {
  it("use the oldest shares first, and take both days' charges off the gain", () => {
    const { sold, held } = portfolioPerformance(
      [
        day("2026-12-02", [trade("buy", "A", 10, "100")], { stt: 1_000 }),
        day("2026-12-09", [trade("buy", "A", 10, "200")]),
        day("2026-12-16", [trade("sell", "A", 15, "300")], { stt: 500 }),
      ],
      market({ A: 300 }),
    );

    // Cost: 1010 for the first ten and 1000 for five of the second. Received: 4500 − 5.
    expect(sold).toEqual([
      {
        date: "2026-12-16",
        securityId: "id_A",
        symbol: "A",
        isInDatabase: true,
        quantity: 15,
        priceTenThousandths: 3_000_000,
        costPaise: 201_000,
        receivedPaise: 449_500,
        gainPaise: 248_500,
        gainPct: expect.closeTo(123.6318, 3),
      },
    ]);
    expect(held).toMatchObject([{ quantity: 5, costPaise: 100_000 }]);
  });

  it("are listed newest first, under the symbol of today", () => {
    const { sold } = portfolioPerformance(
      [
        day("2026-12-02", [{ ...trade("buy", "OLD", 2, "100"), securityId: "id_NEW" }]),
        day("2026-12-03", [{ ...trade("sell", "OLD", 1, "100"), securityId: "id_NEW" }]),
        day("2026-12-04", [trade("sell", "NEW", 1, "100")]),
      ],
      market({ NEW: 100 }),
    );

    expect(sold.map((s) => [s.date, s.symbol])).toEqual([
      ["2026-12-04", "NEW"],
      ["2026-12-03", "NEW"],
    ]);
  });

  it("can be of shares bought the same day, whichever the entry lists first", () => {
    const { sold, held } = portfolioPerformance(
      [day("2026-12-02", [trade("sell", "A", 5, "101"), trade("buy", "A", 5, "100")])],
      market({ A: 100 }),
    );

    expect(sold).toMatchObject([{ gainPaise: 500 }]);
    expect(held).toEqual([]);
  });
});

describe("profit", () => {
  it("is exactly the realised and unrealised gains less the charges not tied to a trade", () => {
    // Three shares for ₹100.01 with uneven charges, so that no cost divides evenly.
    const result = portfolioPerformance(
      [
        cash("2026-12-01", 5_000),
        day("2026-12-02", [trade("buy", "A", 3, "33.3367"), trade("buy", "B", 7, "11.1111")], { stt: 101, sebi: 1 }),
        day("2026-12-03", [trade("buy", "A", 7, "35.0149")], { stt: 13 }),
        day("2026-12-04", [trade("sell", "A", 1, "40.0051")], { stt: 3 }),
        day("2026-12-05", [trade("sell", "A", 5, "31.9999"), trade("sell", "B", 2, "9.0909")], { brokerage: 7 }),
        charge("2026-12-05", "dp", 1_534),
        charge("2026-12-06", "account", 2_000),
        cash("2026-12-07", -1_000),
      ],
      market({ A: 36.15, B: 10.05 }),
    );

    expect(result.netPutInPaise).toBe(400_000);
    expect(result.separateChargesPaise).toBe(3_534);
    expect(result.profitPaise).toBe(result.valuePaise - 400_000);
    expect(result.realisedPaise + result.unrealisedPaise - result.separateChargesPaise).toBe(result.profitPaise);
    expect(result.realisedPaise).toBe(result.sold.reduce((sum, s) => sum + s.gainPaise, 0));
  });

  it("comes with every charge ever paid, by type", () => {
    const { costs, totalCostsPaise } = portfolioPerformance(
      [
        day("2026-12-02", [trade("buy", "A", 1, "100")], { stt: 10, sebi: 1 }),
        day("2026-12-03", [trade("sell", "A", 1, "100")], { stt: 12 }),
        charge("2026-12-03", "dp", 1_534),
      ],
      market({ A: 100 }),
    );

    expect(costs).toEqual([
      { label: "Securities transaction tax", paise: 22 },
      { label: "SEBI turnover fees", paise: 1 },
      { label: "DP charge", paise: 1_534 },
    ]);
    expect(totalCostsPaise).toBe(1_557);
  });
});

describe("returns", () => {
  it("weigh money by when it was added and taken out", () => {
    // 10% a year: 1000 for two years less 500 for one is 1210 − 550 = 660.
    const { returns } = portfolioPerformance(
      [
        cash("2024-12-30", 1_000),
        day("2024-12-30", [trade("buy", "A", 10, "100")]),
        day("2025-12-30", [trade("sell", "A", 5, "100")]),
        cash("2025-12-30", -500),
      ],
      market({ A: 132 }),
    );

    expect(returns).toEqual({ xirrPct: expect.closeTo(10, 6), plainPct: null });
  });

  it("include the plain return on the money added until a year has passed", () => {
    const from = (date: string) =>
      portfolioPerformance([cash(date, 1_000), day(date, [trade("buy", "A", 10, "100")])], market({ A: 110 })).returns;

    expect(from("2025-12-31").plainPct).toBeCloseTo(10, 8);
    expect(from("2025-12-30").plainPct).toBeNull();
  });

  it("are zero for a Portfolio with only cash", () => {
    expect(portfolioPerformance([cash("2026-12-01", 1_000)], market({}))).toMatchObject({
      valuePaise: 100_000,
      cashPaise: 100_000,
      profitPaise: 0,
      held: [],
      sold: [],
      returns: { xirrPct: 0, plainPct: 0 },
    });
  });

  it("have no yearly rate when all the money moved on the final day", () => {
    expect(portfolioPerformance([cash(PRICE_DATE, 1_000)], market({})).returns).toEqual({ xirrPct: null, plainPct: 0 });
  });

  it("run to the last entry when it is newer than the prices", () => {
    const { asOf, returns } = portfolioPerformance(
      [cash("2025-12-31", 1_000), charge("2026-12-31", "account", 10_000)],
      market({}),
    );

    expect(asOf).toBe("2026-12-31");
    expect(returns.xirrPct).toBeCloseTo(-10, 6);
  });

  it("are unknown before anything is entered", () => {
    expect(portfolioPerformance([], market({}))).toMatchObject({
      valuePaise: 0,
      returns: { xirrPct: null, plainPct: null },
      benchmark: null,
    });
  });
});

describe("the Benchmark comparison", () => {
  it("moves the same money on the same dates, at the last close by each", () => {
    const { benchmark } = portfolioPerformance(
      // 12 Dec 2026 is a Saturday.
      [cash("2026-12-01", 1_000), cash("2026-12-12", 1_000), cash("2026-12-21", -500)],
      market({}, { "2026-12-01": 100, "2026-12-11": 200, "2026-12-14": 400, "2026-12-21": 250, [PRICE_DATE]: 300 }),
    );

    // 10 + 5 − 2 = 13 units at 300, from a net 1500.
    expect(benchmark).toEqual({
      kind: "invested",
      valuePaise: 390_000,
      profitPaise: 240_000,
      closeDate: PRICE_DATE,
      isStale: false,
      returns: { xirrPct: null, plainPct: expect.closeTo(120, 8) },
    });
  });

  it("gets a yearly return from the same dates", () => {
    // 1000 for two years at 10% is 1210, and 1000 for one year is 1100.
    const { benchmark } = portfolioPerformance(
      [cash("2024-12-30", 1_000), cash("2025-12-30", 1_000)],
      market({}, { "2024-12-30": 100, "2025-12-30": 110, [PRICE_DATE]: 121 }),
    );

    expect(benchmark).toMatchObject({ valuePaise: 231_000, returns: { xirrPct: expect.closeTo(10, 6), plainPct: null } });
  });

  it("shows the date of its own last close when that is older than the prices", () => {
    const { benchmark } = portfolioPerformance([cash("2026-12-01", 1_000)], market({}, { "2026-12-01": 100 }));

    expect(benchmark).toMatchObject({ closeDate: "2026-12-01", isStale: true });
  });

  it("says when the money taken out is more than it would have had", () => {
    const { benchmark } = portfolioPerformance(
      [cash("2026-12-01", 1_000), cash("2026-12-10", -600)],
      market({}, { "2026-12-01": 100, "2026-12-10": 50 }),
    );

    expect(benchmark).toEqual({ kind: "ranOut", date: "2026-12-10" });
  });

  it("can be taken out completely", () => {
    const { benchmark } = portfolioPerformance(
      [cash("2026-12-01", 100), cash("2026-12-02", 200), cash("2026-12-03", -300)],
      market({}, { "2026-12-01": 23.7 }),
    );

    expect(benchmark).toMatchObject({ kind: "invested", valuePaise: 0, profitPaise: 0 });
  });

  it("says when it has no close by the first of the money", () => {
    const { benchmark } = portfolioPerformance([cash("2026-12-01", 1_000)], market({}, { "2026-12-02": 100 }));

    expect(benchmark).toEqual({ kind: "noClose", date: "2026-12-01" });
  });
});

const dividend = (date: string, symbol: string, amountPaise: number): EntryContent => ({
  kind: "dividend",
  date,
  security: { securityId: `id_${symbol}`, symbol },
  amountPaise,
});
const a = { symbol: "A" };

describe("Corporate Actions", () => {
  const bought = [
    cash("2026-10-01", 10_000),
    day("2026-10-01", [trade("buy", "A", 3, "100")], { stt: 100 }),
    day("2026-10-05", [trade("buy", "A", 5, "200")]),
  ];

  it.each([
    ["split", 80],
    ["bonus", 12],
    ["consolidation", 1],
  ] as const)("keep the total cost of a Holding in a %s", (type, quantityAfter) => {
    const { held } = portfolioPerformance([...bought, shareChange("2026-11-02", type, 8, quantityAfter, a)], market({ A: 50 }));

    expect(held).toMatchObject([{ quantity: quantityAfter, costPaise: 130_100, valuePaise: quantityAfter * 5_000 }]);
  });

  it("spread the cost of each purchase over its own shares, for a sale of the oldest", () => {
    const { sold, held } = portfolioPerformance(
      [...bought, shareChange("2026-11-02", "split", 8, 16, a), day("2026-11-03", [trade("sell", "A", 6, "60")])],
      market({ A: 50 }),
    );

    // The first 3 shares, which are now 6, cost ₹301.
    expect(sold).toMatchObject([{ costPaise: 30_100, gainPaise: 5_900 }]);
    expect(held).toMatchObject([{ quantity: 10, costPaise: 100_000 }]);
  });

  it("don't change shares bought on the ex-date", () => {
    const { held } = portfolioPerformance(
      [day("2026-11-02", [trade("buy", "A", 1, "50")]), ...bought, shareChange("2026-11-02", "bonus", 8, 16, a)],
      market({ A: 50 }),
    );

    expect(held).toMatchObject([{ quantity: 17, costPaise: 135_100 }]);
  });

  it("apply one after another, a split before a bonus on the same ex-date", () => {
    const { held } = portfolioPerformance(
      [...bought, shareChange("2026-11-02", "bonus", 40, 80, a), shareChange("2026-11-02", "split", 8, 40, a)],
      market({ A: 50 }),
    );

    expect(held).toMatchObject([{ quantity: 80, costPaise: 130_100 }]);
  });

  it("don't value new shares at a close from before the ex-date", () => {
    const { held } = portfolioPerformance(
      [...bought, shareChange("2026-12-31", "split", 8, 80, a)],
      market({ A: 200 }),
    );

    expect(held).toMatchObject([{ quantity: 80, valuePaise: 160_000, isCloseBeforeShareChange: true }]);
  });

  it("count cash for a fraction of a share as profit, but not in the cash", () => {
    const { cashPaise, profitPaise, paidToBankPaise } = portfolioPerformance(
      [...bought, shareChange("2026-11-02", "consolidation", 8, 1, { ...a, fractionPaise: 7_000 })],
      market({ A: 1_300 }),
    );

    expect({ cashPaise, profitPaise, paidToBankPaise }).toEqual({ cashPaise: 869_900, profitPaise: 6_900, paidToBankPaise: 7_000 });
  });

  it("keep the total cost across both Securities in a demerger, and the order they were bought in", () => {
    const contents = [
      ...bought,
      demerger("2026-11-02", "A", { symbol: "B", quantity: 4, costMovedPct: 33.33, heldBefore: 8 }),
      day("2026-11-10", [trade("buy", "B", 1, "10")]),
    ];

    const { held } = portfolioPerformance(contents, market({ A: 100, B: 50 }));
    // 33.33% of ₹301 and of ₹1,000.
    expect(held).toMatchObject([
      { symbol: "A", quantity: 8, costPaise: 130_100 - 10_032 - 33_330 },
      { symbol: "B", quantity: 5, costPaise: 10_032 + 33_330 + 1_000 },
    ]);

    const { sold } = portfolioPerformance([...contents, day("2026-11-11", [trade("sell", "B", 1, "50")])], market({}));
    expect(sold).toMatchObject([{ symbol: "B", costPaise: 10_032 }]);
  });

  it("take the cost of each company from the whole when one demerges into several", () => {
    const { held } = portfolioPerformance(
      [
        day("2026-10-01", [trade("buy", "A", 100, "100")]),
        demerger("2026-11-02", "A", { symbol: "B", quantity: 100, costMovedPct: 20 }),
        demerger("2026-11-02", "A", { symbol: "C", quantity: 100, costMovedPct: 30 }),
      ],
      market({}),
    );

    expect(held.map((h) => [h.symbol, h.costPaise])).toEqual([["A", 500_000], ["C", 300_000], ["B", 200_000]]);
  });

  it("give shares in proportion, and say so, when a purchase before a demerger is corrected later", () => {
    const { held, outdatedActions } = portfolioPerformance(
      [
        day("2026-10-01", [trade("buy", "A", 50, "100")]),
        demerger("2026-11-02", "A", { symbol: "B", quantity: 100, costMovedPct: 20, heldBefore: 100 }),
      ],
      market({}),
    );

    expect(held).toMatchObject([{ symbol: "A", quantity: 50 }, { symbol: "B", quantity: 50 }]);
    expect(outdatedActions).toMatchObject([{ held: 50 }]);
  });

  it("sell shares received in a demerger as if bought when the old ones were", () => {
    const { sold } = portfolioPerformance(
      [
        day("2026-10-20", [trade("buy", "B", 5, "10")]),
        ...bought,
        demerger("2026-11-02", "A", { symbol: "B", quantity: 8, costMovedPct: 10, heldBefore: 8 }),
        day("2026-11-11", [trade("sell", "B", 8, "50")]),
      ],
      market({}),
    );

    expect(sold).toMatchObject([{ costPaise: 13_010 }]);
  });
});

describe("dividends", () => {
  const held = [cash("2025-12-30", 1_000), day("2025-12-30", [trade("buy", "A", 10, "100")])];

  it("raise the profit and the yearly return, and leave the cash and the Benchmark as they were", () => {
    const prices = market({ A: 110 }, { "2025-12-30": 100, "2026-12-30": 105 });
    const without = portfolioPerformance(held, prices);
    const withOne = portfolioPerformance([...held, dividend("2026-12-30", "A", 5_000)], prices);

    expect(without).toMatchObject({ cashPaise: 0, profitPaise: 10_000, returns: { xirrPct: expect.closeTo(10, 6) } });
    expect(withOne).toMatchObject({
      cashPaise: 0,
      valuePaise: 110_000,
      profitPaise: 15_000,
      paidToBankPaise: 5_000,
      returns: { xirrPct: expect.closeTo(15, 6) },
    });
    expect(withOne.benchmark).toEqual(without.benchmark);
  });

  it("return more the earlier they were paid, and add up with the other profits", () => {
    const contents = [...held, day("2026-10-01", [trade("sell", "A", 4, "120")]), charge("2026-10-02", "dp", 100)];
    const paidOn = (date: string) => portfolioPerformance([...contents, dividend(date, "A", 5_000)], market({ A: 110 }));

    const early = paidOn("2026-01-15");
    expect(early.returns.xirrPct).toBeGreaterThan(paidOn("2026-12-30").returns.xirrPct!);
    expect(early.profitPaise).toBe(8_000 + 6_000 - 100 + 5_000);
    expect(early.realisedPaise + early.unrealisedPaise - early.separateChargesPaise + early.paidToBankPaise).toBe(early.profitPaise);
  });

  it("count in the plain return", () => {
    const { returns } = portfolioPerformance(
      [cash("2026-06-01", 1_000), dividend("2026-08-01", "A", 5_000)],
      market({}),
    );

    expect(returns.plainPct).toBeCloseTo(5, 6);
  });
});
