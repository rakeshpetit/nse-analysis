import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { marketHealth, openDb } from "../app/data.server";
import { createTestDb, seedBar, seedFactor, type SeedFactor, type TestDb } from "./testDb";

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
  await t.writer.query("TRUNCATE adjusted.screen_factor, core.daily_bar, adjusted.daily_bar, core.security CASCADE");
});

const BEFORE = "2026-11-11";
const DAY = "2026-11-12";

/** A Security's Factors on DAY, with its Daily Bars on DAY and the Trading Day before. */
async function seed(factor: Omit<SeedFactor, "date"> & { previousClose?: number }) {
  const { previousClose, ...rest } = factor;
  const close = rest.close ?? 100;
  await seedBar(t.writer, { id: factor.id, date: BEFORE, close: previousClose ?? close });
  await seedBar(t.writer, { id: factor.id, date: DAY, close });
  await seedFactor(t.writer, { ...rest, date: DAY });
}

async function latest() {
  const { days } = await marketHealth(db, "1Y");
  return days.at(-1)!;
}

describe("marketHealth", () => {
  it("gives the share of Securities whose close is above each average", async () => {
    await seed({ id: "A", ma20: 90, ma50: 90, ma100: 90, ma200: 90 });
    await seed({ id: "B", ma20: 90, ma50: 90, ma100: 90, ma200: 110 });
    await seed({ id: "C", ma20: 90, ma50: 90, ma100: 110, ma200: 110 });
    await seed({ id: "D", ma20: 90, ma50: 100, ma100: 110, ma200: 110 }); // at its MA 50, so not above

    expect(await latest()).toMatchObject({
      date: DAY,
      securityCount: 4,
      pctAboveMa20: 100,
      pctAboveMa50: 75,
      pctAboveMa100: 50,
      pctAboveMa200: 25,
    });
  });

  it("counts advances and declines against the previous close, and an unchanged Security as neither", async () => {
    await seed({ id: "UP1", previousClose: 99 });
    await seed({ id: "UP2", previousClose: 90 });
    await seed({ id: "DOWN", previousClose: 101 });
    await seed({ id: "SAME", previousClose: 100 });

    expect(await latest()).toMatchObject({ securityCount: 4, advances: 2, declines: 1 });
  });

  it("does not count a stock split as a decline", async () => {
    await seedBar(t.writer, { id: "SPLIT", date: BEFORE, close: 200, adjClose: 100 });
    await seedBar(t.writer, { id: "SPLIT", date: DAY, close: 100 });
    await seedFactor(t.writer, { id: "SPLIT", date: DAY });

    expect(await latest()).toMatchObject({ securityCount: 1, advances: 0, declines: 0 });
  });

  it("gives the share with a positive 1-year return", async () => {
    await seed({ id: "GAIN", absoluteReturn: 0.01 });
    await seed({ id: "FLAT", absoluteReturn: 0 });
    await seed({ id: "LOSS", absoluteReturn: -5 });
    await seed({ id: "GAIN2", absoluteReturn: 40 });

    expect(await latest()).toMatchObject({ pctPositiveReturn: 50 });
  });

  it("leaves a Security with a null average or return out of that percentage only", async () => {
    await seed({ id: "FULL" });
    await seed({ id: "NEW", ma200: null, absoluteReturn: null });

    expect(await latest()).toMatchObject({
      securityCount: 2,
      pctAboveMa20: 100,
      pctAboveMa200: 100,
      pctPositiveReturn: 100,
    });
  });

  it("has a null percentage when no Security has that value", async () => {
    await seed({ id: "A", ma200: null });

    expect(await latest()).toMatchObject({ pctAboveMa200: null });
  });

  it.each([
    ["an illiquid Security", { medianTurnover: 9_999_999 }],
    ["a Security with no Median Turnover", { medianTurnover: null }],
    ["a Security outside the Universe, as an ETF is", { inUniverse: false }],
  ])("leaves out %s", async (_, excluded) => {
    await seed({ id: "COUNTED", medianTurnover: 10_000_000, previousClose: 100 });
    await seed({ id: "LEFT_OUT", previousClose: 90, ma20: 200, absoluteReturn: -1, ...excluded });

    expect(await latest()).toMatchObject({
      securityCount: 1,
      pctAboveMa20: 100,
      pctPositiveReturn: 100,
      advances: 0,
    });
  });

  it("gives each Trading Day in the range, oldest first, counted back from the latest", async () => {
    const dates = ["2025-12-22", "2026-06-21", "2026-09-22", DAY, "2026-12-22"];
    for (const date of dates) {
      await seedBar(t.writer, { id: "A", date, close: 100 });
      await seedFactor(t.writer, { id: "A", date });
    }
    const datesIn = async (range: "3M" | "6M" | "1Y") => (await marketHealth(db, range)).days.map((d) => d.date);

    expect(await datesIn("3M")).toEqual(["2026-09-22", DAY, "2026-12-22"]);
    expect(await datesIn("6M")).toEqual(["2026-09-22", DAY, "2026-12-22"]);
    expect(await datesIn("1Y")).toEqual(dates);
  });

  it("compares the first day of a range with the close before the range", async () => {
    await seedBar(t.writer, { id: "A", date: "2026-09-21", close: 90 });
    await seedBar(t.writer, { id: "A", date: "2026-09-22", close: 100 });
    await seedBar(t.writer, { id: "A", date: "2026-12-22", close: 100 });
    await seedFactor(t.writer, { id: "A", date: "2026-09-22" });
    await seedFactor(t.writer, { id: "A", date: "2026-12-22" });

    const { days } = await marketHealth(db, "3M");

    expect(days[0]).toMatchObject({ date: "2026-09-22", advances: 1 });
  });

  it("has no days before any Factors are built", async () => {
    expect(await marketHealth(db, "1Y")).toEqual({ days: [] });
  });
});
