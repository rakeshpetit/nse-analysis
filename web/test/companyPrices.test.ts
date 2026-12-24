import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { companyPrices, openDb, tradingDays } from "../app/data.server";
import { createTestDb, seedBar, seedName, seedSymbolHistory, type TestDb } from "./testDb";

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
const ALL = { from: "2000-01-01", to: "2100-01-01" };
afterEach(async () => {
  await t.writer.query(
    "TRUNCATE core.daily_bar, adjusted.daily_bar, core.security_symbol, core.security_name, core.security CASCADE",
  );
});

describe("companyPrices: name", () => {
  it("is the Security's company name", async () => {
    await seedSymbolHistory(t.writer, "ID1", [{ symbol: "ABC" }]);
    await seedName(t.writer, "ID1", "Abc Industries Limited");

    expect((await companyPrices(db, "ABC", ALL))?.name).toBe("Abc Industries Limited");
  });

  it("falls back to the symbol where no name is known", async () => {
    await seedSymbolHistory(t.writer, "ID1", [{ symbol: "ABC" }]);

    expect((await companyPrices(db, "ABC", ALL))?.name).toBe("ABC");
  });
});

describe("companyPrices: symbol → Security", () => {
  it("is null for a symbol no Security currently trades under", async () => {
    await seedSymbolHistory(t.writer, "ID1", [{ symbol: "KNOWN" }]);
    await seedBar(t.writer, { id: "ID1", symbol: "KNOWN", date: "2026-11-12", close: 10 });

    expect(await companyPrices(db, "NOPE", ALL)).toBeNull();
  });

  it("draws bars from before and after a rename under the current symbol", async () => {
    await seedSymbolHistory(t.writer, "ID1", [
      { symbol: "OLD", to: "2026-11-10" },
      { symbol: "NEW", from: "2026-11-10" },
    ]);
    await seedBar(t.writer, { id: "ID1", symbol: "OLD", date: "2026-11-09", close: 10, adjClose: 11 });
    await seedBar(t.writer, { id: "ID1", symbol: "NEW", date: "2026-11-10", close: 12, adjClose: 12 });

    const result = await companyPrices(db, "NEW", ALL);

    expect(result?.symbol).toBe("NEW");
    expect(result?.bars.map((b) => [b.date, b.close])).toEqual([
      ["2026-11-09", 11],
      ["2026-11-10", 12],
    ]);
  });

  it("does not resolve a retired symbol", async () => {
    await seedSymbolHistory(t.writer, "ID1", [
      { symbol: "OLD", to: "2026-11-10" },
      { symbol: "NEW", from: "2026-11-10" },
    ]);
    await seedBar(t.writer, { id: "ID1", symbol: "NEW", date: "2026-11-10", close: 12 });

    expect(await companyPrices(db, "OLD", ALL)).toBeNull();
  });
});

describe("companyPrices: dates", () => {
  async function seedDays(id: string, dates: string[]) {
    await seedSymbolHistory(t.writer, id, [{ symbol: id }]);
    for (const date of dates) await seedBar(t.writer, { id, date, close: 10 });
  }

  it("returns the bars from the first day to the last, including both", async () => {
    await seedDays("A", ["2026-05-11", "2026-05-12", "2026-08-12", "2026-08-13"]);

    const result = await companyPrices(db, "A", { from: "2026-05-12", to: "2026-08-12" });

    expect(result?.bars.map((b) => b.date)).toEqual(["2026-05-12", "2026-08-12"]);
  });

  it("has no bars, but still the name, without dates", async () => {
    await seedDays("A", ["2026-05-12"]);

    expect(await companyPrices(db, "A", undefined)).toEqual({ symbol: "A", name: "A", bars: [] });
  });

  it("lists every day any Security has a Daily Bar, oldest first", async () => {
    expect(await tradingDays(db)).toEqual([]);

    await seedDays("A", ["2026-05-12", "2026-05-11"]);
    await seedDays("B", ["2026-05-12", "2026-05-13"]);

    expect(await tradingDays(db)).toEqual(["2026-05-11", "2026-05-12", "2026-05-13"]);
  });
});

describe("companyPrices: bar contents", () => {
  it("returns the Adjusted open, high, low and close, not the unadjusted ones", async () => {
    await seedSymbolHistory(t.writer, "A", [{ symbol: "A" }]);
    await seedBar(t.writer, { id: "A", date: "2026-11-12", close: 100, adjClose: 25, qty: 1000, adjQty: 4000 });
    await t.writer.query("UPDATE adjusted.daily_bar SET open = 24, high = 26, low = 23");

    expect((await companyPrices(db, "A", ALL))?.bars).toEqual([
      { date: "2026-11-12", open: 24, high: 26, low: 23, close: 25, volume: 4000 },
    ]);
  });

  it("gives each day's Adjusted traded quantity, so volume has no step at a split's ex-date", async () => {
    await seedSymbolHistory(t.writer, "A", [{ symbol: "A" }]);
    // 1:4 split with ex-date 2026-11-12: the unadjusted quantity quadruples, the Adjusted one does not.
    await seedBar(t.writer, { id: "A", date: "2026-11-11", close: 100, adjClose: 25, qty: 1000, adjQty: 4000 });
    await seedBar(t.writer, { id: "A", date: "2026-11-12", close: 25, qty: 4000, adjQty: 4000 });

    expect((await companyPrices(db, "A", ALL))?.bars.map((b) => b.volume)).toEqual([4000, 4000]);
  });
});
