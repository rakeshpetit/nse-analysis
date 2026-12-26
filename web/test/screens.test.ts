import { describe, expect, it } from "vitest";
import { applyLimitParams, changedFilterParams, checkLimits, filtersOf, LOW_VOLATILITY, MODERATE_BETA_MOMENTUM, SCREENS, SHARPE_MOMENTUM } from "../app/screens";

const apply = (query: string, screen = MODERATE_BETA_MOMENTUM) =>
  applyLimitParams(screen, new URLSearchParams(query));

describe("filtersOf", () => {
  it("offers every filter, and Averaged Sharpe Return only where the Screen ranks by it", () => {
    const keys = (screen: typeof LOW_VOLATILITY) => filtersOf(screen).map((f) => f.key);

    expect(keys(MODERATE_BETA_MOMENTUM)).toContain("averagedSharpeReturn");
    expect(keys(LOW_VOLATILITY)).toEqual([
      "marketCapCr",
      "absoluteReturn",
      "sharpeReturn",
      "beta",
      "volatility",
      "positiveDays",
      "circuitHits",
      "medianTurnoverCr",
      "below52wHigh",
    ]);
  });

  it("fills in the Screen's own limits", () => {
    expect(filtersOf(MODERATE_BETA_MOMENTUM).find((f) => f.key === "beta")).toMatchObject({
      min: { param: "minBeta", value: undefined },
      max: { param: "maxBeta", value: 1.25 },
    });
  });
});

describe("applyLimitParams", () => {
  it("leaves every Screen as it is without limits in the URL", () => {
    for (const screen of SCREENS) {
      expect(apply("date=2026-11-12&show=50", screen)).toEqual({ screen, isChanged: false, redundantParams: [] });
    }
  });

  it("changes the limits given, and adds ones the Screen doesn't have", () => {
    const result = apply("maxBeta=0.8&minBeta=-5&maxMarketCapCr=5000&date=2026-11-12")!;

    expect(result.isChanged).toBe(true);
    expect(result.screen.limits).toEqual({
      ...MODERATE_BETA_MOMENTUM.limits,
      maxBeta: 0.8,
      minBeta: -5,
      maxMarketCapCr: 5000,
    });
  });

  it("removes a limit of the Screen's own that is given empty", () => {
    const result = apply("minAbsoluteReturn=")!;

    expect(result.isChanged).toBe(true);
    expect(result.screen.limits).not.toHaveProperty("minAbsoluteReturn");
    expect(MODERATE_BETA_MOMENTUM.limits.minAbsoluteReturn).toBe(6.5);
  });

  it("reports the parameters that only repeat what the Screen does", () => {
    expect(apply("maxBeta=1.250&minMarketCapCr=900&minBeta=")).toEqual({
      screen: MODERATE_BETA_MOMENTUM,
      isChanged: false,
      redundantParams: ["minMarketCapCr", "minBeta", "maxBeta"],
    });
  });

  it("ignores a filter the Screen's page doesn't offer, and anything that isn't a limit", () => {
    expect(apply("minAveragedSharpeReturn=1&rankBy=beta&series=SM&aboveMa200=0", LOW_VOLATILITY)).toEqual({
      screen: LOW_VOLATILITY,
      isChanged: false,
      redundantParams: [],
    });
  });

  it.each([" ", "abc", "1,5", "1.2.3", "0x10", "Infinity", "NaN", "1e999", "1;DROP TABLE x"])("rejects %j", (value) => {
    expect(apply(`maxBeta=${encodeURIComponent(value)}`)).toBeUndefined();
  });
});

describe("the moving average filter", () => {
  it.each([200, 100, 50])("can be set to MA %d, on a Screen with or without one", (days) => {
    const result = apply(`aboveMa=${days}`, LOW_VOLATILITY)!;

    expect(result.screen.aboveMa).toBe(days);
    expect(result.isChanged).toBe(true);
  });

  it("is removed when given empty", () => {
    const result = apply("aboveMa=")!;

    expect(result.screen.aboveMa).toBeUndefined();
    expect(result.isChanged).toBe(true);
  });

  it("reports a parameter that repeats the Screen's own", () => {
    expect(apply("aboveMa=200")).toMatchObject({ isChanged: false, redundantParams: ["aboveMa"] });
    expect(apply("aboveMa=", LOW_VOLATILITY)).toMatchObject({ isChanged: false, redundantParams: ["aboveMa"] });
  });

  it.each(["150", "20", "200.0", "abc"])("rejects %j", (value) => {
    expect(apply(`aboveMa=${value}`)).toBeUndefined();
  });

  it("carries over to links about the same Screen", () => {
    const params = changedFilterParams(LOW_VOLATILITY, new URLSearchParams("aboveMa=50&date=2026-11-12"));

    expect(params.toString()).toBe("aboveMa=50");
  });
});

describe("the Ranking Window", () => {
  it.each([9, 6])("can be set to %d months, keeping the limits given", (months) => {
    const result = apply(`rankingWindow=${months}&maxVolatility=40`, SHARPE_MOMENTUM)!;

    expect(result).toMatchObject({ isChanged: true, redundantParams: [] });
    expect(result.screen.rankingWindow).toBe(months);
    expect(result.screen.limits).toEqual({ ...SHARPE_MOMENTUM.limits, maxVolatility: 40 });
  });

  it("reports the default as redundant", () => {
    expect(apply("rankingWindow=12", SHARPE_MOMENTUM)).toEqual({
      screen: SHARPE_MOMENTUM,
      isChanged: false,
      redundantParams: ["rankingWindow"],
    });
  });

  it.each(["", "3", "6.0", "1y"])("rejects %j", (value) => {
    expect(apply(`rankingWindow=${value}`, SHARPE_MOMENTUM)).toBeUndefined();
  });

  it("is ignored by a Screen that doesn't offer it", () => {
    const params = new URLSearchParams("rankingWindow=6");

    expect(applyLimitParams(MODERATE_BETA_MOMENTUM, params)).toEqual({
      screen: MODERATE_BETA_MOMENTUM,
      isChanged: false,
      redundantParams: [],
    });
    expect(changedFilterParams(MODERATE_BETA_MOMENTUM, params).toString()).toBe("");
  });

  it("carries over to links about the same Screen", () => {
    const params = new URLSearchParams("rankingWindow=6&show=50&maxBeta=1");

    expect(changedFilterParams(LOW_VOLATILITY, params).toString()).toBe("rankingWindow=6&maxBeta=1");
  });

  it("names only the filters that cover it", () => {
    const covering = (query: string, covers: string) =>
      filtersOf(apply(query, LOW_VOLATILITY)!.screen).filter((f) => f.covers === covers).map((f) => f.label);

    expect(covering("rankingWindow=6", "rankingWindow")).toEqual(["Sharpe Return 6m", "Beta 6m", "Volatility 6m (%)"]);
    expect(covering("", "rankingWindow")).toEqual(["Sharpe Return 1y", "Beta 1y", "Volatility 1y (%)"]);
    expect(covering("rankingWindow=6", "day")).toEqual(["Market Cap (₹ Cr)"]);
    expect(covering("rankingWindow=6", "year")).toHaveLength(5);
  });
});

describe("checkLimits", () => {
  const values = {
    marketCapCr: 1000,
    absoluteReturn: 20,
    averagedSharpeReturn: 2,
    sharpeReturn: 2,
    beta: 1,
    volatility: 10,
    positiveDays: 55,
    circuitHits: 0,
    medianTurnoverCr: 2,
    below52wHigh: 5,
  };
  const screen = { ...LOW_VOLATILITY, limits: { minBeta: 1, maxBeta: 1, maxVolatility: 20 } };

  it("includes both ends of a range", () => {
    expect(checkLimits(screen, values)).toBe("passes");
    expect(checkLimits(screen, { ...values, beta: 0.99 })).toBe("fails");
    expect(checkLimits(screen, { ...values, beta: 1.01 })).toBe("fails");
  });

  it("reports a missing value only when no limit is broken", () => {
    expect(checkLimits(screen, { ...values, beta: null })).toBe("missing");
    expect(checkLimits(screen, { ...values, beta: null, volatility: 30 })).toBe("fails");
    expect(checkLimits(screen, { ...values, marketCapCr: null })).toBe("passes");
  });
});
