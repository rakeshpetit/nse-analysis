import { describe, expect, it } from "vitest";
import { solveXirrPct } from "../app/xirr";

describe("solveXirrPct", () => {
  it("matches the worked example in Excel's XIRR documentation", () => {
    const moves = [
      { date: "2008-01-01", paiseIn: 10_000 },
      { date: "2008-03-01", paiseIn: -2_750 },
      { date: "2008-10-30", paiseIn: -4_250 },
      { date: "2009-02-15", paiseIn: -3_250 },
    ];

    expect(solveXirrPct(moves, { date: "2009-04-01", paise: 2_750 })).toBeCloseTo(37.3362535, 5);
  });

  it("is the plain return over exactly a year, up or down", () => {
    const moves = [{ date: "2025-01-01", paiseIn: 1_000 }];

    expect(solveXirrPct(moves, { date: "2026-01-01", paise: 1_250 })).toBeCloseTo(25, 8);
    expect(solveXirrPct(moves, { date: "2026-01-01", paise: 400 })).toBeCloseTo(-60, 8);
  });

  it("counts later money only from when it was added", () => {
    // 1000 for two years at 10% is 1210, and 1000 for one year is 1100.
    const moves = [
      { date: "2025-01-01", paiseIn: 1_000 },
      { date: "2026-01-01", paiseIn: 1_000 },
    ];

    expect(solveXirrPct(moves, { date: "2027-01-01", paise: 2_310 })).toBeCloseTo(10, 8);
  });

  it("still has an answer once everything has been taken out", () => {
    const moves = [
      { date: "2025-01-01", paiseIn: 1_000 },
      { date: "2026-01-01", paiseIn: -1_100 },
    ];

    expect(solveXirrPct(moves, { date: "2026-12-31", paise: 0 })).toBeCloseTo(10, 8);
  });

  it("is zero when nothing was gained or lost", () => {
    expect(solveXirrPct([{ date: "2026-12-01", paiseIn: 1_000 }], { date: "2026-12-31", paise: 1_000 })).toBe(0);
  });

  it("has no answer without time passing, money put in, or anything left", () => {
    expect(solveXirrPct([], { date: "2026-12-31", paise: 0 })).toBeNull();
    expect(solveXirrPct([{ date: "2026-12-31", paiseIn: 1_000 }], { date: "2026-12-31", paise: 1_100 })).toBeNull();
    expect(solveXirrPct([{ date: "2026-12-01", paiseIn: 1_000 }], { date: "2026-12-31", paise: 0 })).toBeNull();
    expect(solveXirrPct([{ date: "2026-12-01", paiseIn: 1_000 }], { date: "2026-12-31", paise: -5 })).toBeNull();
  });

  it("has an answer for a loss within days, however steep the yearly rate", () => {
    // 0.95 to the power 182.5 is 0.0000861, and 0.5 to the power 365 is nothing at all.
    const moves = [{ date: "2026-12-29", paiseIn: 1_000 }];

    expect(solveXirrPct(moves, { date: "2026-12-31", paise: 950 })).toBeCloseTo(-99.9914, 3);
    expect(solveXirrPct(moves, { date: "2026-12-30", paise: 500 })).toBeCloseTo(-100, 8);
  });

  it("has an answer up to 9,900%", () => {
    const moves = [{ date: "2025-01-01", paiseIn: 100 }];

    expect(solveXirrPct(moves, { date: "2026-01-01", paise: 9_900 })).toBeCloseTo(9_800, 6);
    expect(solveXirrPct(moves, { date: "2026-01-01", paise: 10_100 })).toBeNull();
  });

  it("has no answer when a few days would become an absurd yearly rate", () => {
    // 5% in a day is about 5,000,000,000% a year.
    expect(solveXirrPct([{ date: "2026-12-30", paiseIn: 1_000 }], { date: "2026-12-31", paise: 1_050 })).toBeNull();
  });
});
