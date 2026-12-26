import { describe, expect, it } from "vitest";
import { parseExitLimits } from "../app/exitLimits";
import { SHARPE_MOMENTUM } from "../app/screens";

const parse = (query: string) => parseExitLimits(SHARPE_MOMENTUM, new URLSearchParams(query));

describe("parseExitLimits", () => {
  it("has none by default, whatever the Screen limits", () => {
    expect(parse("maxBeta=1&aboveMa=50")).toEqual({
      entered: {}, exitLimits: { limits: {} }, errors: [], redundantParams: [],
    });
  });

  it("reads limits on values the Screen doesn't limit, and drops empty ones", () => {
    expect(parse("exitAboveMa=100&exitMaxVolatility=60&exitMinAbsoluteReturn=-5&exitMaxBeta=")).toEqual({
      entered: { exitAboveMa: "100", exitMaxVolatility: "60", exitMinAbsoluteReturn: "-5" },
      exitLimits: { aboveMa: 100, limits: { maxVolatility: 60, minAbsoluteReturn: -5 } },
      errors: [],
      redundantParams: ["exitMaxBeta"],
    });
  });

  it.each([
    ["exitAboveMa=20", "50, 100 or 200 days"],
    ["exitMaxBeta=high", "Exit Limit on Beta 1y must be a number"],
    ["exitMinBeta=2&exitMaxBeta=1", "Beta 1y has a min above its max"],
  ])("explains what is wrong with %s", (query, message) => {
    expect(parse(query).errors).toEqual([expect.stringContaining(message)]);
  });
});
