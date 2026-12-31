import { afterEach, describe, expect, it } from "vitest";
import { SHARPE_MOMENTUM } from "../app/screens";
import { parseStrategyLink, type Strategy } from "../app/strategy";

const BACKTEST = "http://localhost:5173/screens/sharpe-momentum/backtest";
function strategyOf(link: string): Strategy {
  const parsed = parseStrategyLink(link);
  if ("errors" in parsed) throw new Error(parsed.errors.join());
  return parsed.strategy;
}
const errorsOf = (link: string) => {
  const parsed = parseStrategyLink(link);
  return "errors" in parsed ? parsed.errors : [];
};

describe("a Strategy from a Backtest link", () => {
  const originalLimits = SHARPE_MOMENTUM.limits;
  afterEach(() => {
    SHARPE_MOMENTUM.limits = originalLimits;
  });

  it("has every setting, including the defaults the link leaves out", () => {
    expect(strategyOf(BACKTEST)).toEqual({
      backtestPath: "/screens/sharpe-momentum/backtest",
      screen: {
        slug: "sharpe-momentum",
        name: "Sharpe Based Momentum",
        series: ["EQ", "BE"],
        aboveMa: 200,
        limits: { minMedianTurnoverCr: 1, minAbsoluteReturn: 6.5, maxBelow52wHigh: 25 },
        rankBy: "sharpeReturn",
        rankingWindow: 12,
        direction: "highestFirst",
      },
      exitLimits: { limits: {} },
      stockCount: 20,
      exitRank: 50,
      trimLimit: null,
    });
  });

  it("takes changed and removed settings, and leaves out the dates and seed", () => {
    const strategy = strategyOf(
      `${BACKTEST}?minAbsoluteReturn=&maxVolatility=60&aboveMa=&rankingWindow=6&stocks=15&exitRank=&trimLimit=10&exitMaxVolatility=65&exitAboveMa=100&start=2025-01-01&end=nonsense&seed=5`,
    );
    expect(strategy).toMatchObject({
      stockCount: 15,
      exitRank: null,
      trimLimit: 10,
      exitLimits: { aboveMa: 100, limits: { maxVolatility: 65 } },
      screen: { rankingWindow: 6, limits: { minMedianTurnoverCr: 1, maxBelow52wHigh: 25, maxVolatility: 60 } },
    });
    expect(strategy.screen.aboveMa).toBeUndefined();
    expect(strategy.screen.limits).not.toHaveProperty("minAbsoluteReturn");
    expect(strategy.backtestPath).not.toMatch(/start|end=|seed/);
  });

  it("doesn't change when the Screen does", () => {
    const strategy = strategyOf(BACKTEST);
    SHARPE_MOMENTUM.limits = { minAbsoluteReturn: 99 };
    expect(strategy.screen.limits).toEqual({ minMedianTurnoverCr: 1, minAbsoluteReturn: 6.5, maxBelow52wHigh: 25 });
  });

  it("refuses what isn't a Backtest link", () => {
    for (const link of ["", "hello", "http://localhost/screens/sharpe-momentum", "http://localhost/screens/unknown/backtest"]) {
      expect(errorsOf(link)).toHaveLength(1);
    }
  });

  it("refuses settings a Backtest would, and ones it doesn't know, which it would ignore", () => {
    expect(errorsOf(`${BACKTEST}?stocks=20&exitRank=20`)[0]).toMatch(/Exit Rank must be higher/);
    expect(errorsOf(`${BACKTEST}?exitMaxVolatility=high`)[0]).toMatch(/must be a number/);
    expect(errorsOf(`${BACKTEST}?maxVolatility=high`)).toHaveLength(1);
    expect(errorsOf(`${BACKTEST}?maxVolatilty=60`)).toEqual(["The link has a setting this app doesn’t know: maxVolatilty."]);
  });
});
