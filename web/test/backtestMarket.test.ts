import { afterAll, beforeAll, expect, it } from "vitest";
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

it("ranks a day's Screen Result and says why the others are missing from it", async () => {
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

  expect(await market().ranking(DAY)).toEqual(
    ["FIRST", "SECOND"].map((id) => ({ securityId: id, symbol: id, name: id })),
  );
  const ids = ["OUTSIDE", "MOVED", "BELOW", "UNRANKED", "BETA", "SMALL", "ABSENT"];
  expect(Object.fromEntries(await market().whyNotRanked(DAY, ids))).toEqual({
    OUTSIDE: "left the Universe",
    MOVED: "moved to Series BE",
    BELOW: "not above MA 200",
    UNRANKED: "no value to rank by",
    BETA: "Beta 1.3, max 1.25",
    SMALL: "Market Cap (₹ Cr) 0, min 900",
    ABSENT: "didn’t trade on the ranking day",
  });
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

  expect((await market50.ranking(day)).map((s) => s.symbol)).toEqual(["UNDER200"]);
  expect(Object.fromEntries(await market50.whyNotRanked(day, ["UNDER50"]))).toEqual({ UNDER50: "not above MA 50" });
});
