import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { openDb, screenResult } from "../app/data.server";
import { SHARPE_MOMENTUM } from "../app/screens";
import {
  createTestDb,
  seedBar,
  seedFactor,
  seedIssueSize,
  seedName,
  seedSymbolHistory,
  type SeedFactor,
  type TestDb,
} from "./testDb";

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
afterEach(async () => {
  await t.writer.query(
    "TRUNCATE adjusted.screen_factor, core.daily_bar, adjusted.daily_bar, core.issue_size, core.security_name, core.security_symbol, core.security CASCADE",
  );
});

const DAY = "2026-11-12";

/** A Factor row and the Daily Bar it was derived from. */
async function seed(factor: Omit<SeedFactor, "date"> & { date?: string }) {
  const { date = DAY, ...rest } = factor;
  await seedBar(t.writer, { id: factor.id, symbol: factor.symbol, date, close: factor.close ?? 100 });
  await seedFactor(t.writer, { ...rest, date });
}

async function passing(date?: string) {
  const result = await screenResult(db, SHARPE_MOMENTUM, date);
  return result!.securities.map((s) => s.symbol);
}

describe("screenResult", () => {
  it("ranks every passing Security by Sharpe Return, highest first, ties by symbol", async () => {
    await seed({ id: "LOW", sharpeReturn: 1 });
    await seed({ id: "TIE_B", sharpeReturn: 3 });
    await seed({ id: "TIE_A", sharpeReturn: 3 });
    for (let n = 0; n < 30; n++) await seed({ id: `MID${n}`, sharpeReturn: 2 });
    await seedIssueSize(t.writer, "TIE_A", DAY, 10_000_000); // × ₹100 close = 100 Cr
    await seedName(t.writer, "TIE_A", "Tie Industries Limited");

    const { securities } = (await screenResult(db, SHARPE_MOMENTUM))!;

    expect(securities).toHaveLength(33);
    expect(securities[0]).toEqual({
      rank: 1,
      symbol: "TIE_A",
      name: "Tie Industries Limited",
      series: "EQ",
      marketCapCr: 100,
      absoluteReturn: 20,
      sharpeReturn: 3,
      beta: 1,
      volatility: 10,
      ma200: 90,
      close: 100,
    });
    expect(securities[1]).toMatchObject({ rank: 2, symbol: "TIE_B", name: "TIE_B", marketCapCr: null });
    expect(securities[32]).toMatchObject({ rank: 33, symbol: "LOW" });
  });

  it.each([
    ["outside the Universe", { inUniverse: false }],
    ["in Series SM", { series: "SM" }],
    ["with a Median Turnover under ₹1 crore", { medianTurnover: 9_999_999 }],
    ["with an Absolute Return under 6.5%", { absoluteReturn: 6.49 }],
    ["closing at its MA 200", { ma200: 100 }],
    ["with fewer than 200 bars", { ma200: null }],
    ["more than 25% below its 52-week high", { high52w: 134 }],
    ["with no 1y Factors", { absoluteReturn: null, sharpeReturn: null, volatility: null, medianTurnover: null }],
  ])("excludes a Security %s", async (_, failing) => {
    await seed({ id: "PASSES" });
    await seed({ id: "FAILS", ...failing });

    expect(await passing()).toEqual(["PASSES"]);
  });

  it("includes Series BE and Securities exactly on the turnover, return and 52-week-high limits", async () => {
    await seed({ id: "EDGE", series: "BE", medianTurnover: 10_000_000, absoluteReturn: 6.5, close: 75, high52w: 100, ma200: 70 });

    expect(await passing()).toEqual(["EDGE"]);
  });

  it("shows any past Trading Day, with the Market Cap and symbol rules of that page", async () => {
    await seed({ id: "ID1", symbol: "OLDNAME", date: "2026-11-10", sharpeReturn: 2 });
    await seed({ id: "ID1", symbol: "NEWNAME", date: DAY, sharpeReturn: 5 });
    await seedSymbolHistory(t.writer, "ID1", [
      { symbol: "OLDNAME", to: "2026-11-11" },
      { symbol: "NEWNAME", from: "2026-11-11" },
    ]);
    await seedIssueSize(t.writer, "ID1", "2026-11-09", 10_000_000, "OLDNAME"); // carried to the 10th: 100 Cr
    await seedIssueSize(t.writer, "ID1", DAY, 90_000_000, "NEWNAME");
    await seed({ id: "LATER", date: DAY });

    const result = (await screenResult(db, SHARPE_MOMENTUM, "2026-11-10"))!;

    expect(result.tradeDate).toBe("2026-11-10");
    expect(result.tradingDays).toEqual([DAY, "2026-11-10"]);
    expect(result.securities).toMatchObject([{ symbol: "NEWNAME", marketCapCr: 100, sharpeReturn: 2 }]);
  });

  it("defaults to the latest Trading Day with Factors, even when nothing passes on it", async () => {
    await seed({ id: "A", date: "2026-11-10" });
    await seed({ id: "A", date: DAY, inUniverse: false });

    const result = (await screenResult(db, SHARPE_MOMENTUM))!;

    expect(result).toMatchObject({ tradeDate: DAY, securities: [] });
  });

  it.each(["2026-11-11", "2027-01-01", "yesterday"])("has no result for %s, which has no Factors", async (date) => {
    await seed({ id: "A", date: "2026-11-10" });
    await seed({ id: "A", date: DAY });

    expect(await screenResult(db, SHARPE_MOMENTUM, date)).toBeNull();
  });

  it("has no Trading Days before any Factors are built", async () => {
    expect(await screenResult(db, SHARPE_MOMENTUM)).toEqual({ tradingDays: [], tradeDate: null, securities: [] });
  });
});
