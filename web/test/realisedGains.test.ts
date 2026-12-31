import { describe, expect, it } from "vitest";
import { parseTradePrice } from "../app/money";
import type { CorporateAction } from "../app/pendingActions";
import type { DayCharges, EntryContent, Trade } from "../app/portfolio";
import { realisedGains, symbolsWithUncheckedGains } from "../app/realisedGains";
import { demerger, shareChange } from "./portfolioFixtures";

function traded(date: string, side: Trade["side"], quantity: number, price: string, charges: DayCharges = {}): EntryContent {
  const trade: Trade = { side, securityId: "id_A", symbol: "A", quantity, priceTenThousandths: parseTradePrice(price)! };
  return { kind: "trades", date, trades: [trade], charges };
}
const a = { symbol: "A" };
const SOLD_B: EntryContent = {
  kind: "trades",
  date: "2027-01-06",
  trades: [{ side: "sell", securityId: "id_B", symbol: "B", quantity: 5, priceTenThousandths: 800_000 }],
  charges: {},
};

describe("the long-term holding period", () => {
  it.each([
    ["under", "2027-03-09", "short"],
    ["at", "2027-03-10", "short"],
    ["over", "2027-03-11", "long"],
  ])("makes a sale just %s twelve months, on %s, %s-term", (_, soldOn, term) => {
    const [year] = realisedGains([traded("2026-03-10", "buy", 10, "100"), traded(soldOn, "sell", 10, "150")]);

    expect(year).toMatchObject({
      gains: [{ boughtOn: "2026-03-10", soldOn, term, gainPaise: 50_000 }],
      shortTermPaise: term === "short" ? 50_000 : 0,
      longTermPaise: term === "long" ? 50_000 : 0,
    });
  });
});

describe("financial years", () => {
  it("run from April to March, newest first", () => {
    const years = realisedGains([
      traded("2026-01-05", "buy", 30, "100"),
      traded("2027-04-01", "sell", 10, "130"),
      traded("2027-03-31", "sell", 10, "120"),
      traded("2026-03-31", "sell", 10, "110"),
    ]);

    expect(years.map((y) => [y.financialYear, y.shortTermPaise, y.longTermPaise])).toEqual([
      ["2027-28", 0, 30_000],
      ["2026-27", 0, 20_000],
      ["2025-26", 10_000, 0],
    ]);
  });

  it("are none before anything is sold", () => {
    expect(realisedGains([traded("2026-01-05", "buy", 30, "100")])).toEqual([]);
  });
});

describe("a sale of shares bought on different days", () => {
  it("uses the oldest first, and has a short-term and a long-term part", () => {
    // Received: 10 × 133.337 = 1333.37, less 0.02 of brokerage, is 1333.35; 7 of the 10 shares get 933.34.
    const [year] = realisedGains([
      traded("2027-01-04", "buy", 5, "120"),
      traded("2026-01-05", "buy", 7, "100"),
      traded("2027-02-01", "sell", 10, "133.337", { brokerage: 2 }),
    ]);

    const sale = { securityId: "id_A", symbol: "A", soldOn: "2027-02-01" };
    expect(year).toEqual({
      financialYear: "2026-27",
      gains: [
        { ...sale, quantity: 7, boughtOn: "2026-01-05", receivedPaise: 93_334, costPaise: 70_000, gainPaise: 23_334, term: "long" },
        { ...sale, quantity: 3, boughtOn: "2027-01-04", receivedPaise: 40_001, costPaise: 36_000, gainPaise: 4_001, term: "short" },
      ],
      shortTermPaise: 4_001,
      longTermPaise: 23_334,
    });
  });
});

describe("charges", () => {
  it("of the purchase and the sale come off the gain, except securities transaction tax", () => {
    const [year] = realisedGains([
      traded("2026-04-10", "buy", 10, "100", { brokerage: 2_000, stt: 100, stampDuty: 15 }),
      traded("2026-05-10", "sell", 10, "150", { brokerage: 2_000, igst: 360, stt: 150 }),
      { kind: "charge", date: "2026-05-10", chargeType: "dp", amountPaise: 1_534, security: null },
    ]);

    expect(year).toMatchObject({ gains: [{ costPaise: 102_015, receivedPaise: 147_640, gainPaise: 45_625 }], shortTermPaise: 45_625 });
  });
});

describe("a sale after a Corporate Action", () => {
  const bought = traded("2026-01-05", "buy", 10, "100");

  it("counts the shares of a split as bought when the old ones were, at the same total cost", () => {
    const [year] = realisedGains([
      bought,
      shareChange("2026-06-01", "split", 10, 50, a),
      traded("2027-01-06", "sell", 25, "30"),
    ]);

    expect(year).toMatchObject({ gains: [{ quantity: 25, boughtOn: "2026-01-05", costPaise: 50_000, gainPaise: 25_000, term: "long" }] });
  });

  it("gives bonus shares no cost and their own purchase date, and leaves the old ones as they were", () => {
    const [year] = realisedGains([
      bought,
      shareChange("2026-06-01", "bonus", 10, 20, a),
      traded("2027-01-06", "sell", 15, "60"),
    ]);

    expect(year).toMatchObject({
      gains: [
        { quantity: 10, boughtOn: "2026-01-05", costPaise: 100_000, gainPaise: -40_000, term: "long" },
        { quantity: 5, boughtOn: "2026-06-01", costPaise: 0, gainPaise: 30_000, term: "short" },
      ],
      shortTermPaise: 30_000,
      longTermPaise: -40_000,
    });
  });

  it("counts bonus shares from their allotment when that is known, after shares bought before it", () => {
    const [year] = realisedGains([
      bought,
      { ...shareChange("2026-06-01", "bonus", 10, 20, a), allottedOn: "2026-06-03" },
      traded("2026-06-02", "buy", 10, "50"),
      traded("2027-06-03", "sell", 30, "60"),
    ]);

    expect(year!.gains.map((g) => [g.boughtOn, g.costPaise, g.term])).toEqual([
      ["2026-01-05", 100_000, "long"],
      ["2026-06-02", 50_000, "long"],
      ["2026-06-03", 0, "short"],
    ]);
  });

  it("counts the shares received in a demerger as bought when the old ones were", () => {
    const [year] = realisedGains([
      bought,
      demerger("2026-06-01", "A", { symbol: "B", quantity: 5, costMovedPct: 30, heldBefore: 10 }),
      SOLD_B,
    ]);

    expect(year).toMatchObject({ gains: [{ symbol: "B", boughtOn: "2026-01-05", costPaise: 30_000, gainPaise: 10_000, term: "long" }] });
  });
});

describe("the symbols whose gains may be wrong", () => {
  const contents = [traded("2026-01-05", "buy", 10, "100"), traded("2026-07-01", "sell", 5, "60")];
  const bonus: CorporateAction = {
    securityId: "id_A",
    symbol: "A",
    exDate: "2026-06-01",
    type: "bonus",
    description: "Bonus 1:1",
    shareRatio: { after: 2, before: 1 },
  };

  it("are those sold with a Corporate Action not recorded before the sale", () => {
    expect(symbolsWithUncheckedGains(contents, [bonus])).toEqual(["A"]);
    expect(symbolsWithUncheckedGains(contents, [{ ...bonus, exDate: "2026-07-02" }])).toEqual([]);
    expect(symbolsWithUncheckedGains(contents, [{ ...bonus, type: "rights", shareRatio: null }])).toEqual([]);
    expect(symbolsWithUncheckedGains([...contents, shareChange("2026-06-01", "bonus", 10, 20, a)], [bonus])).toEqual([]);
  });

  it("include those received in a demerger after one that isn't recorded", () => {
    const received = { symbol: "B", quantity: 5, costMovedPct: 30, heldBefore: 10 };
    const soldAfter = (exDate: string) => [traded("2026-01-05", "buy", 10, "100"), demerger(exDate, "A", received), SOLD_B];

    expect(symbolsWithUncheckedGains(soldAfter("2026-06-15"), [bonus])).toEqual(["B"]);
    expect(symbolsWithUncheckedGains(soldAfter("2026-05-15"), [bonus])).toEqual([]);
  });

  it("include those with one recorded for another number of shares", () => {
    expect(symbolsWithUncheckedGains([...contents, shareChange("2026-06-01", "bonus", 8, 16, a)], [bonus])).toEqual(["A"]);
  });
});
