import { describe, expect, it } from "vitest";
import { applyThresholdParams, LOW_VOLATILITY, MODERATE_BETA_MOMENTUM, SCREENS, thresholdsOf } from "../app/screens";

const apply = (query: string, screen = MODERATE_BETA_MOMENTUM) =>
  applyThresholdParams(screen, new URLSearchParams(query));

describe("thresholdsOf", () => {
  it("lists only the thresholds the Screen has, with its values", () => {
    expect(thresholdsOf(LOW_VOLATILITY).map((t) => [t.param, t.value])).toEqual([["minMedianTurnover", 10_000_000]]);
    expect(thresholdsOf(MODERATE_BETA_MOMENTUM).map((t) => t.param)).toEqual([
      "minMedianTurnover",
      "minAbsoluteReturn",
      "minShareOf52wHigh",
      "maxCircuitHits",
      "maxBeta",
      "minMarketCapCr",
    ]);
  });
});

describe("applyThresholdParams", () => {
  it("leaves every Screen as it is without thresholds in the URL", () => {
    for (const screen of SCREENS) {
      expect(apply("date=2026-11-12&show=50", screen)).toEqual({ screen, isChanged: false, ownValueParams: [] });
    }
  });

  it("replaces the thresholds given", () => {
    expect(apply("maxBeta=0.8&minAbsoluteReturn=-5&date=2026-11-12")).toEqual({
      screen: { ...MODERATE_BETA_MOMENTUM, maxBeta: 0.8, minAbsoluteReturn: -5 },
      isChanged: true,
      ownValueParams: [],
    });
  });

  it("reports the parameters that only repeat the Screen's own value", () => {
    expect(apply("maxBeta=1.250&minMarketCapCr=900")).toEqual({
      screen: MODERATE_BETA_MOMENTUM,
      isChanged: false,
      ownValueParams: ["maxBeta", "minMarketCapCr"],
    });
  });

  it("ignores a threshold the Screen doesn't have, and anything that isn't a threshold", () => {
    expect(apply("maxBeta=0.5&rankBy=beta&series=SM&aboveMa200=0", LOW_VOLATILITY)).toEqual({
      screen: LOW_VOLATILITY,
      isChanged: false,
      ownValueParams: [],
    });
  });

  it.each(["", " ", "abc", "1,5", "1.2.3", "0x10", "Infinity", "NaN", "1e999", "1e300", "1;DROP TABLE x"])(
    "rejects %j",
    (value) => {
      expect(apply(`maxBeta=${encodeURIComponent(value)}`)).toBeUndefined();
    },
  );
});
