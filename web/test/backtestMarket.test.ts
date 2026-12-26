import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { backtestMarket, benchmarkCloses, openDb } from "../app/data.server";
import { LOW_VOLATILITY, MODERATE_BETA_MOMENTUM } from "../app/screens";
import { createTestDb, seedBar, seedFactor, seedIssueSize, type SeedFactor, type TestDb } from "./testDb";

const DAY = "2026-11-12";
const BEFORE = "2026-11-11";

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

const market = () => backtestMarket(db, MODERATE_BETA_MOMENTUM);

it("ranks a day's Screen Result and judges the Holdings against it", async () => {
  const seed = async (factor: Omit<SeedFactor, "date">, issueSize = 100_000_000) => {
    await seedBar(t.writer, { id: factor.id, date: DAY, close: factor.close ?? 100 });
    await seedFactor(t.writer, { ...factor, date: DAY });
    await seedIssueSize(t.writer, factor.id, DAY, issueSize);
  };
  await seed({ id: "SECOND", averagedSharpeReturn: 2 });
  await seed({ id: "FIRST", averagedSharpeReturn: 3 });
  await seed({ id: "OUTSIDE", inUniverse: false });
  await seed({ id: "MOVED", series: "BE" });
  await seed({ id: "BELOW", ma200: 100 });
  await seed({ id: "UNRANKED", averagedSharpeReturn: null });
  await seed({ id: "BETA", beta: 1.3 });
  await seed({ id: "SMALL" }, 1);

  const ids = ["OUTSIDE", "MOVED", "BELOW", "UNRANKED", "BETA", "SMALL", "ABSENT"];
  const { ranking, pastExitLimit, standings } = await market().rankingDay(DAY, ids);
  expect(ranking).toEqual(["FIRST", "SECOND"].map((id) => ({ securityId: id, symbol: id, name: id })));
  expect(pastExitLimit).toEqual(new Set());
  expect(Object.fromEntries([...standings].map(([id, s]) => [id, s.entryFailure]))).toEqual({
    OUTSIDE: "left the Universe",
    MOVED: "moved to Series BE",
    BELOW: "not above MA 200",
    UNRANKED: "no value to rank by",
    BETA: "Beta 1.3, max 1.25",
    SMALL: "Market Cap (₹ Cr) 0, min 900",
  });
  expect([...standings].filter(([, s]) => s.leftUniverse).map(([id]) => id)).toEqual(["OUTSIDE"]);
  expect(standings.get("UNRANKED")!.rank).toBeNull();
});

it("finds Locked Days from the previous close, on the same share basis", async () => {
  const day = "2026-10-02";
  const pair = async (id: string, before: number, close: number, adjBefore = before) => {
    await seedBar(t.writer, { id, date: "2026-10-01", close: before, adjClose: adjBefore });
    await seedBar(t.writer, { id, date: day, close });
  };
  await pair("UP", 100, 105);
  await pair("DOWN", 100, 95);
  await pair("SAME", 100, 100);
  await pair("SPLIT", 500, 105, 100);
  await pair("MOVING", 100, 105);
  await t.writer.query("UPDATE adjusted.daily_bar SET high = 106 WHERE security_id = 'MOVING' AND trade_date = $1", [day]);
  await seedBar(t.writer, { id: "NEW", date: day, close: 50 });

  expect(Object.fromEntries(await market().openingTrades(day))).toEqual({
    UP: { open: 105, locked: "above" },
    DOWN: { open: 95, locked: "below" },
    SAME: { open: 100, locked: null },
    SPLIT: { open: 105, locked: "above" },
    MOVING: { open: 105, locked: null },
    NEW: { open: 50, locked: null },
  });
});

it("reads unadjusted closes, and the Adjustment Factors after the first day", async () => {
  await seedBar(t.writer, { id: "HELD", date: BEFORE, close: 500, adjClose: 100 });
  await seedBar(t.writer, { id: "HELD", date: DAY, close: 101 });
  const factor = (exDate: string, num: number) =>
    t.writer.query(
      `INSERT INTO adjusted.adjustment_factor
         (security_id, symbol, ex_date, factor_num, factor_den, cumulative_num, cumulative_den, jump_num, jump_den)
       VALUES ('HELD', 'HELD', $1, $2, 1, $2, 1, $2, 1)`,
      [exDate, num],
    );
  await factor("2026-11-10", 1); // a dividend
  await factor(BEFORE, 3);
  await factor(DAY, 5);
  await factor("2026-11-13", 7);

  expect(await market().histories(["HELD"], BEFORE, DAY)).toEqual(
    new Map([["HELD", { closes: new Map([[BEFORE, 500], [DAY, 101]]), factors: [{ exDate: DAY, factor: 5 }] }]]),
  );
});

it("reads the Benchmark's closes between two days", async () => {
  await t.writer.query("INSERT INTO core.benchmark_close VALUES ('2026-11-10', 1), ($1, 2), ($2, 3)", [BEFORE, DAY]);

  expect(await benchmarkCloses(db, BEFORE, DAY)).toEqual(new Map([[BEFORE, 2], [DAY, 3]]));
});

it("ranks and explains by the moving average the Screen asks for", async () => {
  const day = "2026-11-20";
  for (const id of ["UNDER50", "UNDER200"]) await seedBar(t.writer, { id, date: day, close: 100 });
  await seedFactor(t.writer, { id: "UNDER50", date: day, ma50: 110, ma200: 90 });
  await seedFactor(t.writer, { id: "UNDER200", date: day, ma50: 90, ma200: 110 });
  const market50 = backtestMarket(db, { ...LOW_VOLATILITY, aboveMa: 50 });

  const { ranking, standings } = await market50.rankingDay(day, ["UNDER50"]);
  expect(ranking.map((s) => s.symbol)).toEqual(["UNDER200"]);
  expect(standings.get("UNDER50")!.entryFailure).toBe("not above MA 50");
});

describe("with Exit Limits", () => {
  const day = "2026-11-24";
  const seed = async (factor: Omit<SeedFactor, "date">) => {
    await seedBar(t.writer, { id: factor.id, date: day, close: 100 });
    await seedFactor(t.writer, { ...factor, date: day });
  };
  beforeAll(async () => {
    await seed({ id: "CALM", volatility: 10 });
    await seed({ id: "MIDDLE", volatility: 20, beta: 1.5, ma50: 100 });
    await seed({ id: "FAILS", volatility: 25, beta: 2.1, ma50: 90 });
    await seed({ id: "WILD", volatility: 30, beta: null, ma50: null });
  });
  const ids = ["CALM", "MIDDLE", "FAILS", "WILD"];
  const screen = { ...LOW_VOLATILITY, limits: { maxBeta: 2 } };

  it("ranks a Holding outside the Screen Result where its Factor puts it, moving nobody", async () => {
    const lenient = { ...LOW_VOLATILITY, limits: { maxBeta: 1.6 } };
    await seed({ id: "LAST", volatility: 40, beta: 1 });
    const { ranking, standings } = await backtestMarket(db, lenient).rankingDay(day, [...ids, "LAST"]);

    expect(ranking.map((s) => s.symbol)).toEqual(["CALM", "MIDDLE", "LAST"]);
    expect([...standings].map(([id, s]) => [id, s.rank])).toEqual([
      ["CALM", 1], ["MIDDLE", 2], ["FAILS", 3], ["WILD", 3], ["LAST", 3],
    ]);
  });

  it("lists each one broken, but not at its limit or without a value", async () => {
    const exits = { aboveMa: 50, limits: { maxBeta: 1.5, minVolatility: 20 } } as const;
    const { pastExitLimit, standings } = await backtestMarket(db, screen, exits).rankingDay(day, ids);

    expect(Object.fromEntries([...standings].map(([id, s]) => [id, s.brokenExitLimits]))).toMatchObject({
      CALM: expect.arrayContaining(["Volatility 1y (%) 10, min 20"]),
      MIDDLE: ["not above MA 50"],
      FAILS: ["Beta 1y 2.1, max 1.5"],
      WILD: [],
    });
    expect(pastExitLimit).toEqual(new Set(["CALM", "MIDDLE"]));
  });
});

it("ranks, limits and sells by the Screen's Ranking Window", async () => {
  const day = "2026-11-26";
  const seed = async (factor: Omit<SeedFactor, "date">) => {
    await seedBar(t.writer, { id: factor.id, date: day, close: 100 });
    await seedFactor(t.writer, { ...factor, date: day });
  };
  await seed({ id: "CALM_NOW", volatility: 50, volatility6m: 5, beta: 3 });
  await seed({ id: "CALM_BEFORE", volatility: 5, volatility6m: 50 });
  await seed({ id: "HIGH_BETA_NOW", volatility6m: 20, beta6m: 3 });
  await seed({ id: "NEWLY_LISTED", volatility: null, sharpeReturn: null, beta: null, volatility6m: 1 });
  const screen = { ...LOW_VOLATILITY, rankingWindow: 6, limits: { maxBeta: 2 } } as const;
  const ids = ["CALM_NOW", "CALM_BEFORE", "HIGH_BETA_NOW", "NEWLY_LISTED"];

  const { ranking, standings } = await backtestMarket(db, screen, { limits: { maxVolatility: 40 } }).rankingDay(day, ids);

  expect(ranking.map((s) => s.symbol)).toEqual(["CALM_NOW", "CALM_BEFORE"]);
  expect(standings.get("CALM_NOW")).toMatchObject({ rank: 1, brokenExitLimits: [] });
  expect(standings.get("CALM_BEFORE")).toMatchObject({ rank: 2, brokenExitLimits: ["Volatility 6m (%) 50, max 40"] });
  expect(standings.get("HIGH_BETA_NOW")).toMatchObject({ rank: 2, entryFailure: "Beta 6m 3, max 2" });
  expect(standings.get("NEWLY_LISTED")).toMatchObject({ rank: null, entryFailure: "no value to rank by" });
});
