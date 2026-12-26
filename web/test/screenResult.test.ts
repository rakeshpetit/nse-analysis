import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openDb, screenResult } from "../app/data.server";
import {
  AVERAGED_SHARPE_MOMENTUM,
  LOW_BETA,
  LOW_VOLATILITY,
  MODERATE_BETA_MOMENTUM,
  SHARPE_MOMENTUM,
  type Screen,
} from "../app/screens";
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

async function passing(screen: Screen = SHARPE_MOMENTUM) {
  const result = await screenResult(db, screen);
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
      securityId: "TIE_A",
      symbol: "TIE_A",
      name: "Tie Industries Limited",
      series: "EQ",
      marketCapCr: 100,
      absoluteReturn: 20,
      sharpeReturn: 3,
      beta: 1,
      volatility: 10,
      positiveDays: 55,
      ma200: 90,
      close: 100,
      averagedSharpeReturn: 2,
      circuitHits: 0,
      medianTurnoverCr: 2,
      below52wHigh: expect.closeTo(100 / 11, 8),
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

  it("neither filters nor ranks by Positive Days, on any Screen", async () => {
    await seed({ id: "A", positiveDays: null });
    await seed({ id: "B", positiveDays: 1 });
    await seed({ id: "C", positiveDays: 99 });

    for (const screen of [SHARPE_MOMENTUM, AVERAGED_SHARPE_MOMENTUM, LOW_VOLATILITY, LOW_BETA]) {
      expect(await passing(screen), screen.slug).toEqual(["A", "B", "C"]);
    }
  });

  it.each([
    [50, { ma50: 100 }],
    [100, { ma100: 100 }],
    [200, { ma200: 100 }],
  ] as const)("can require a close above MA %d alone", async (days, atAverage) => {
    await seed({ id: "PASSES", ma50: 90, ma100: 90, ma200: 90 });
    await seed({ id: "FAILS", ...atAverage });

    expect(await passing({ ...LOW_VOLATILITY, aboveMa: days })).toEqual(["PASSES"]);
  });

  it("has no Trading Days before any Factors are built", async () => {
    expect(await screenResult(db, SHARPE_MOMENTUM)).toEqual({
      tradingDays: [],
      tradeDate: null,
      securities: [],
      symbolsMissingValue: [],
    });
  });
});

describe("Low Volatility", () => {
  it("ranks by Volatility, lowest first, ties by symbol", async () => {
    await seed({ id: "WILD", volatility: 40 });
    await seed({ id: "CALM_B", volatility: 5 });
    await seed({ id: "CALM_A", volatility: 5 });

    expect(await passing(LOW_VOLATILITY)).toEqual(["CALM_A", "CALM_B", "WILD"]);
  });

  it.each([
    ["outside the Universe, as an ETF is", { inUniverse: false }],
    ["in Series SM", { series: "SM" }],
    ["with a Median Turnover under ₹1 crore", { medianTurnover: 9_999_999 }],
    ["with no Volatility", { volatility: null }],
  ])("excludes a Security %s", async (_, failing) => {
    await seed({ id: "PASSES" });
    await seed({ id: "FAILS", ...failing });

    expect(await passing(LOW_VOLATILITY)).toEqual(["PASSES"]);
  });

  it("has no return, MA 200 or 52-week-high filter, and takes Series BE", async () => {
    await seed({ id: "FALLEN", series: "BE", absoluteReturn: -50, ma200: 200, high52w: 300 });

    expect(await passing(LOW_VOLATILITY)).toEqual(["FALLEN"]);
  });

  it("keeps a Security whose price never moved, which has no Sharpe Return", async () => {
    await seed({ id: "FLAT", volatility: 0, sharpeReturn: null, absoluteReturn: 0 });

    const { securities } = (await screenResult(db, LOW_VOLATILITY))!;

    expect(securities).toMatchObject([{ symbol: "FLAT", volatility: 0, sharpeReturn: null }]);
  });
});

describe("Low Beta", () => {
  it("ranks by Beta, lowest first, ties by symbol", async () => {
    await seed({ id: "HIGH", beta: 1.5 });
    await seed({ id: "INVERSE", beta: -0.2 });
    await seed({ id: "STEADY_B", beta: 0.5 });
    await seed({ id: "STEADY_A", beta: 0.5 });

    expect(await passing(LOW_BETA)).toEqual(["INVERSE", "STEADY_A", "STEADY_B", "HIGH"]);
  });

  it.each([
    ["outside the Universe", { inUniverse: false }],
    ["in Series BE", { series: "BE" }],
    ["with a Median Turnover under ₹1 crore", { medianTurnover: 9_999_999 }],
    ["closing at its MA 200", { ma200: 100 }],
    ["with no Beta", { beta: null }],
  ])("excludes a Security %s", async (_, failing) => {
    await seed({ id: "PASSES" });
    await seed({ id: "FAILS", ...failing });

    expect(await passing(LOW_BETA)).toEqual(["PASSES"]);
  });

  it("has no return or 52-week-high filter", async () => {
    await seed({ id: "FALLEN", absoluteReturn: -50, high52w: 300 });

    expect(await passing(LOW_BETA)).toEqual(["FALLEN"]);
  });
});

describe("Averaged Sharpe Momentum", () => {
  it("ranks by Averaged Sharpe Return, highest first, ties by symbol", async () => {
    await seed({ id: "SPIKE", sharpeReturn: 9, averagedSharpeReturn: 1 });
    await seed({ id: "STEADY_B", sharpeReturn: 2, averagedSharpeReturn: 3 });
    await seed({ id: "STEADY_A", sharpeReturn: 2, averagedSharpeReturn: 3 });

    expect(await passing(AVERAGED_SHARPE_MOMENTUM)).toEqual(["STEADY_A", "STEADY_B", "SPIKE"]);
  });

  it("passes a Security with 20 Circuit Hits but not one with 21", async () => {
    await seed({ id: "TWENTY", circuitHits: 20 });
    await seed({ id: "TWENTY_ONE", circuitHits: 21 });

    expect(await passing(AVERAGED_SHARPE_MOMENTUM)).toEqual(["TWENTY"]);
  });

  it.each([
    ["with no Averaged Sharpe Return", { averagedSharpeReturn: null }],
    ["outside the Universe", { inUniverse: false }],
    ["in Series SM", { series: "SM" }],
    ["with a Median Turnover under ₹1 crore", { medianTurnover: 9_999_999 }],
    ["with an Absolute Return under 6.5%", { absoluteReturn: 6.49 }],
    ["closing at its MA 200", { ma200: 100 }],
    ["more than 25% below its 52-week high", { high52w: 134 }],
  ])("excludes a Security %s", async (_, failing) => {
    await seed({ id: "PASSES" });
    await seed({ id: "FAILS", ...failing });

    expect(await passing(AVERAGED_SHARPE_MOMENTUM)).toEqual(["PASSES"]);
  });

  it("leaves Sharpe Based Momentum without a Circuit Hit or Averaged Sharpe Return filter", async () => {
    await seed({ id: "A", circuitHits: 21, averagedSharpeReturn: null });

    expect(await passing(SHARPE_MOMENTUM)).toEqual(["A"]);
  });
});

describe.each([
  ["the latest Trading Day", DAY, undefined],
  ["a past Trading Day", "2026-11-10", "2026-11-10"],
])("Moderate Beta Momentum on %s", (_, date, asked) => {
  const SHARES_FOR_900_CR = 90_000_000; // at ₹100

  beforeEach(async () => {
    if (asked) await seed({ id: "LATEST_ONLY", date: DAY, inUniverse: false });
  });

  async function seedSized(factor: Partial<SeedFactor> & { id: string }, issueSize: number | null = SHARES_FOR_900_CR) {
    await seed({ date, ...factor });
    if (issueSize !== null) await seedIssueSize(t.writer, factor.id, date, issueSize);
  }

  async function result() {
    return (await screenResult(db, MODERATE_BETA_MOMENTUM, asked))!;
  }

  it("ranks by Averaged Sharpe Return, highest first, ties by symbol", async () => {
    await seedSized({ id: "LOW", averagedSharpeReturn: 1 });
    await seedSized({ id: "TIE_B", averagedSharpeReturn: 3 });
    await seedSized({ id: "TIE_A", averagedSharpeReturn: 3 });

    expect((await result()).securities.map((s) => s.symbol)).toEqual(["TIE_A", "TIE_B", "LOW"]);
  });

  it("passes a Beta of exactly 1.25 and a Market Cap of exactly ₹900 crore, but nothing beyond them", async () => {
    await seedSized({ id: "EDGE", beta: 1.25 });
    await seedSized({ id: "HIGH_BETA", beta: 1.2501 });
    await seedSized({ id: "SMALL" }, SHARES_FOR_900_CR - 1);

    expect(await result()).toMatchObject({ securities: [{ symbol: "EDGE" }], symbolsMissingValue: [] });
  });

  it.each([
    ["in Series BE", { series: "BE" }],
    ["with no Averaged Sharpe Return", { averagedSharpeReturn: null }],
    ["outside the Universe", { inUniverse: false }],
    ["with a Median Turnover under ₹1 crore", { medianTurnover: 9_999_999 }],
    ["with an Absolute Return under 6.5%", { absoluteReturn: 6.49 }],
    ["closing at its MA 200", { ma200: 100 }],
    ["more than 25% below its 52-week high", { high52w: 134 }],
    ["with 21 Circuit Hits", { circuitHits: 21 }],
  ])("neither passes nor names a Security %s, even with no Beta", async (_, failing) => {
    await seedSized({ id: "PASSES" });
    await seedSized({ id: "FAILS", ...failing });
    await seedSized({ id: "FAILS_NO_BETA", ...failing, beta: null });

    expect(await result()).toMatchObject({ securities: [{ symbol: "PASSES" }], symbolsMissingValue: [] });
  });

  it("names, by symbol, the Securities left out only for a missing Beta or Market Cap", async () => {
    await seedSized({ id: "PASSES" });
    await seedSized({ id: "NO_CAP" }, null);
    await seedSized({ id: "NO_BETA", beta: null });
    await seedSized({ id: "NEITHER", beta: null }, null);

    expect(await result()).toMatchObject({
      securities: [{ rank: 1, symbol: "PASSES" }],
      symbolsMissingValue: ["NEITHER", "NO_BETA", "NO_CAP"],
    });
  });

  it("does not name a Security missing one value and failing the other limit", async () => {
    await seedSized({ id: "NO_BETA_SMALL", beta: null }, SHARES_FOR_900_CR - 1);
    await seedSized({ id: "NO_CAP_HIGH_BETA", beta: 2 }, null);

    expect(await result()).toMatchObject({ securities: [], symbolsMissingValue: [] });
  });
});

it("names no Security as left out on the other Screens", async () => {
  await seed({ id: "NO_BETA_NO_CAP", beta: null });

  for (const screen of [SHARPE_MOMENTUM, AVERAGED_SHARPE_MOMENTUM, LOW_VOLATILITY, LOW_BETA]) {
    const result = (await screenResult(db, screen))!;
    expect(result.symbolsMissingValue, screen.slug).toEqual([]);
  }
});

it("applies changed limits, including a fraction of a Circuit Hit", async () => {
  await seed({ id: "A", circuitHits: 2, medianTurnover: 20_000_000 });
  await seed({ id: "B", circuitHits: 3, medianTurnover: 30_000_000 });
  const { limits } = AVERAGED_SHARPE_MOMENTUM;

  expect(await passing({ ...AVERAGED_SHARPE_MOMENTUM, limits: { ...limits, maxCircuitHits: 2.5 } })).toEqual(["A"]);
  expect(await passing({ ...AVERAGED_SHARPE_MOMENTUM, limits: { ...limits, minMedianTurnoverCr: 2.5 } })).toEqual(["B"]);
});

it("names a Security with no value for a limit that was added", async () => {
  await seed({ id: "KNOWN" });
  await seed({ id: "UNKNOWN", positiveDays: null });

  const result = (await screenResult(db, { ...LOW_VOLATILITY, limits: { minPositiveDays: 50 } }))!;

  expect(result).toMatchObject({ securities: [{ symbol: "KNOWN" }], symbolsMissingValue: ["UNKNOWN"] });
});

describe.each([9, 6] as const)("over a Ranking Window of %d months", (months) => {
  const over = (screen: Screen, limits = screen.limits): Screen => ({ ...screen, rankingWindow: months, limits });
  /** One Factor's value over this window, with the other windows saying the opposite. */
  const inWindow = (factor: "sharpeReturn" | "volatility" | "beta", value: number) => ({
    [factor]: 10 - value,
    [`${factor}9m`]: 10 - value,
    [`${factor}6m`]: 10 - value,
    [`${factor}${months}m`]: value,
  });

  it.each([
    [SHARPE_MOMENTUM, "sharpeReturn", ["HIGH", "LOW"], { minSharpeReturn: 5 }, ["HIGH"]],
    [LOW_VOLATILITY, "volatility", ["LOW", "HIGH"], { maxVolatility: 5 }, ["LOW"]],
    [LOW_BETA, "beta", ["LOW", "HIGH"], { maxBeta: 5 }, ["LOW"]],
  ] as const)("ranks, filters and shows $slug by that window", async (screen, factor, ranked, limits, passed) => {
    await seed({ id: "LOW", ...inWindow(factor, 1) });
    await seed({ id: "HIGH", ...inWindow(factor, 9) });

    const { securities } = (await screenResult(db, over(screen)))!;
    expect(securities.map((s) => s.symbol)).toEqual(ranked);
    expect(securities.find((s) => s.symbol === "HIGH")![factor]).toBe(9);
    expect(await passing(over(screen, { ...screen.limits, ...limits }))).toEqual(passed);
  });

  it("neither ranks nor names a Security without 1y Factors, whatever the filters", async () => {
    await seed({ id: "KNOWN" });
    const noYear = { absoluteReturn: null, sharpeReturn: null, volatility: null, beta: null, medianTurnover: null };
    await seed({ id: "NEWLY_LISTED", ...noYear });

    for (const screen of [over(LOW_VOLATILITY), over(LOW_VOLATILITY, {}), over(SHARPE_MOMENTUM), over(LOW_BETA)]) {
      const result = (await screenResult(db, screen))!;
      expect(result).toMatchObject({ securities: [{ symbol: "KNOWN" }], symbolsMissingValue: [] });
    }
  });
});
