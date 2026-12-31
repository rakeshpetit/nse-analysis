import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { navMarket, openDb, portfolioMarket } from "../app/data.server";
import { createTestDb, seedBar, seedBenchmarkClose, seedName, seedSymbolHistory, type TestDb } from "./testDb";

let t: TestDb;
let db: ReturnType<typeof openDb>;
beforeAll(async () => {
  t = await createTestDb();
  db = openDb(t.url);
});
afterAll(async () => {
  await db.end();
  await t.drop();
});

describe("portfolioMarket", () => {
  it("has no price date before any prices are loaded", async () => {
    expect(await portfolioMarket(db, ["ID1"], "2026-12-01")).toEqual({
      priceDate: null,
      securities: new Map(),
      benchmark: new Map(),
    });
  });

  it("gives each Security its own latest unadjusted close, under its current symbol", async () => {
    await seedSymbolHistory(t.writer, "ID1", [
      { symbol: "OLD", to: "2026-12-10" },
      { symbol: "NEW", from: "2026-12-10" },
    ]);
    await seedName(t.writer, "ID1", "Renamed Limited");
    await seedSymbolHistory(t.writer, "ID2", [{ symbol: "STALE" }]);
    await seedSymbolHistory(t.writer, "ID3", [{ symbol: "NEVER" }]);
    await seedBar(t.writer, { id: "ID1", symbol: "OLD", date: "2026-12-09", close: 90 });
    await seedBar(t.writer, { id: "ID1", symbol: "NEW", date: "2026-12-10", close: 100.55, adjClose: 50 });
    await seedBar(t.writer, { id: "ID2", symbol: "STALE", date: "2026-12-08", close: 7 });
    // Closes over a holiday weekend, and one newer than the prices.
    for (const [date, close] of [["2026-10-01", 1], ["2026-11-27", 2], ["2026-12-10", 3], ["2026-12-11", 4]] as const) {
      await seedBenchmarkClose(t.writer, date, close);
    }

    const { priceDate, securities, benchmark } = await portfolioMarket(db, ["ID1", "ID2", "ID3", "GONE"], "2026-12-01");

    expect(priceDate).toBe("2026-12-10");
    expect(Object.fromEntries(securities)).toEqual({
      ID1: { symbol: "NEW", name: "Renamed Limited", lastClose: { date: "2026-12-10", close: 100.55 } },
      ID2: { symbol: "STALE", name: "STALE", lastClose: { date: "2026-12-08", close: 7 } },
      ID3: { symbol: "NEVER", name: "NEVER", lastClose: null },
    });
    expect([...benchmark].sort()).toEqual([
      ["2026-11-27", 2],
      ["2026-12-10", 3],
    ]);
  });

  it("still has the last Benchmark close when money first moved after it", async () => {
    const { benchmark } = await portfolioMarket(db, [], "2026-12-31");

    expect([...benchmark]).toEqual([["2026-12-10", 3]]);
  });

  it("has no Benchmark closes when no money has moved", async () => {
    expect((await portfolioMarket(db, [], null)).benchmark).toEqual(new Map());
  });
});

describe("navMarket", () => {
  it("starts a Trading Day early, with each Security's last close by the first date", async () => {
    const market = await navMarket(db, ["ID1", "ID2", "ID3"], "2026-12-10");

    expect(market.tradingDays).toEqual(["2026-12-09", "2026-12-10"]);
    expect(Object.fromEntries(market.closes)).toEqual({
      ID1: [{ date: "2026-12-10", close: 100.55 }],
      ID2: [{ date: "2026-12-08", close: 7 }],
      ID3: [],
    });
    expect([...market.benchmark]).toEqual([["2026-12-10", 3]]);
  });

  it("is empty when nothing traded from the first date on", async () => {
    expect((await navMarket(db, ["ID1"], "2026-12-31")).tradingDays).toEqual([]);
  });
});
