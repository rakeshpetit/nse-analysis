import { describe, expect, it } from "vitest";
import { parseTradePrice } from "../app/money";
import type { EntryContent, Trade } from "../app/portfolio";
import { portfolioNav, type NavMarket } from "../app/portfolioNav";
import { portfolioPerformance } from "../app/portfolioPerformance";
import { demerger, shareChange } from "./portfolioFixtures";

const cash = (date: string, rupees: number): EntryContent => ({
  kind: "cash",
  date,
  direction: rupees > 0 ? "added" : "withdrawn",
  amountPaise: Math.abs(rupees) * 100,
});
const trade = (date: string, side: Trade["side"], quantity: number, price: string, symbol = "A", stt = 0): EntryContent => ({
  kind: "trades",
  date,
  trades: [{ side, securityId: `id_${symbol}`, symbol, quantity, priceTenThousandths: parseTradePrice(price)! }],
  charges: stt === 0 ? {} : { stt },
});
const dividend = (date: string, rupees: number): EntryContent => ({
  kind: "dividend",
  date,
  security: { securityId: "id_A", symbol: "A" },
  amountPaise: rupees * 100,
});

const DAYS = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08"];
/** Closes line up with `days`; null is a day without one. */
function market(
  closes: Record<string, (number | null)[]>,
  { days = DAYS, benchmark = [] }: { days?: string[]; benchmark?: (number | null)[] } = {},
): NavMarket {
  const dated = (values: (number | null)[]) =>
    values.flatMap((close, i) => (close === null ? [] : [{ date: days[i]!, close }]));
  return {
    tradingDays: days,
    closes: new Map(Object.entries(closes).map(([symbol, values]) => [`id_${symbol}`, dated(values)])),
    benchmark: new Map(dated(benchmark).map(({ date, close }) => [date, close])),
  };
}
function navOf(contents: EntryContent[], navMarket: NavMarket) {
  const nav = portfolioNav(contents, navMarket);
  if (!nav) throw new Error("There is no NAV");
  return nav;
}
const near = (values: number[]) => values.map((value) => expect.closeTo(value, 6));

describe("money added and taken out", () => {
  const held = [cash("2026-12-02", 2_000), trade("2026-12-02", "buy", 10, "100")];
  const flat = market({ A: [100, 100, 100, 100, 100, 100] });

  it("never changes the NAV by itself", () => {
    const { days, navs, leftOutPaise } = navOf([...held, cash("2026-12-03", 50_000), cash("2026-12-07", -40_000)], flat);

    expect(days).toEqual(DAYS);
    expect(navs).toEqual(near([100, 100, 100, 100, 100, 100]));
    expect(leftOutPaise).toBe(0);
  });

  it("leaves later price moves to the money that was there for them", () => {
    const { navs } = navOf(
      [cash("2026-12-02", 1_000), trade("2026-12-02", "buy", 10, "100"), cash("2026-12-04", 1_100), cash("2026-12-07", -1_100)],
      market({ A: [100, 100, 110, 110, 110, 121] }),
    );

    expect(navs).toEqual(near([100, 100, 110, 110, 110, 121]));
  });

  it("counts from before the day's trades when added, and until after them when taken out", () => {
    const { navs } = navOf(
      [
        cash("2026-12-02", 1_000),
        trade("2026-12-02", "buy", 10, "100"),
        trade("2026-12-04", "sell", 10, "90"),
        cash("2026-12-04", -900),
        cash("2026-12-04", 1_000),
        trade("2026-12-04", "buy", 10, "100", "B"),
      ],
      market({ A: [100, 100, 100, 90, 90, 90], B: [100, 100, 100, 100, 100, 100] }),
    );

    // Added 1,000 to 1,000, lost 100 of it.
    expect(navs).toEqual(near([100, 100, 100, 95, 95, 95]));
  });

  it("gives about −1% when a large sum added late falls 1% in a day", () => {
    const days = ["2025-12-31", "2026-01-01", "2026-12-30", "2026-12-31"];
    const { returnPct } = navOf(
      [cash("2026-01-01", 100), cash("2026-12-31", 100_000), trade("2026-12-31", "buy", 1_001, "100")],
      market({ A: [100, 100, 100, 99] }, { days }),
    );

    expect(returnPct).toBeCloseTo(-1, 5);
  });

  it("only once and never taken out gives the plain return", () => {
    const contents = [cash("2026-12-02", 1_500), trade("2026-12-02", "buy", 10, "100", "A", 700)];
    const { returns } = portfolioPerformance(contents, {
      priceDate: DAYS.at(-1)!,
      securities: new Map([["id_A", { symbol: "A", name: "A", lastClose: { date: DAYS.at(-1)!, close: 112.35 } }]]),
      benchmark: new Map(),
    });

    const { returnPct } = navOf(contents, market({ A: [100, 101, 97, 105, 99, 112.35] }));

    expect(returnPct).toBeCloseTo(returns.plainPct!, 9);
    expect(returnPct).toBeCloseTo(7.7667, 3); // 1616.50 from 1500
  });
});

describe("everything taken out", () => {
  const emptied = [
    cash("2026-12-01", 1_000),
    trade("2026-12-01", "buy", 10, "100"),
    trade("2026-12-02", "sell", 10, "110"),
    cash("2026-12-02", -1_100),
  ];

  it("holds the NAV, which goes on from there when money is added again", () => {
    const { navs, leftOutPaise } = navOf(
      [...emptied, cash("2026-12-04", 5_000), trade("2026-12-04", "buy", 50, "100")],
      market({ A: [100, 110, 90, 100, 100, 120] }),
    );

    expect(navs).toEqual(near([100, 110, 110, 110, 110, 132]));
    expect(leftOutPaise).toBe(0);
  });

  it("reports a dividend paid afterwards, which has no money to be a return on", () => {
    const { navs, leftOutPaise } = navOf([...emptied, dividend("2026-12-04", 20)], market({ A: [100, 110, 1, 1, 1, 1] }));

    expect(navs.at(-1)).toBeCloseTo(110, 6);
    expect(leftOutPaise).toBe(2_000);
  });
});

describe("Corporate Actions and dividends", () => {
  const held = [cash("2026-12-01", 1_000), trade("2026-12-01", "buy", 10, "100")];

  it("don't move the NAV on a split or bonus, even without a close on the ex-date", () => {
    const contents = [...held, shareChange("2026-12-03", "split", 10, 50, { symbol: "A" }), shareChange("2026-12-07", "bonus", 50, 100, { symbol: "A" })];

    const { navs } = navOf(contents, market({ A: [100, 100, 20, 20, null, 10] }));

    expect(navs).toEqual(near([100, 100, 100, 100, 100, 100]));
  });

  it("raise the NAV by a dividend, once", () => {
    const { navs } = navOf([...held, dividend("2026-12-03", 50)], market({ A: [100, 100, 100, 100, 100, 100] }));

    expect(navs).toEqual(near([100, 100, 105, 105, 105, 105]));
  });

  it("count shares received in a demerger at cost until they have a close", () => {
    const contents = [...held, demerger("2026-12-03", "A", { symbol: "B", quantity: 10, costMovedPct: 20, heldBefore: 10 })];

    const { navs, olderCloses } = navOf(contents, market({ A: [100, 100, 80, 80, 80, 80], B: [null, null, null, null, 25, 25] }));

    expect(navs).toEqual(near([100, 100, 100, 100, 105, 105]));
    expect(olderCloses).toEqual([{ symbol: "B", from: "2026-12-03", to: "2026-12-04", closeDate: null }]);
  });
});

describe("days", () => {
  const held = [cash("2026-12-02", 1_000), trade("2026-12-02", "buy", 10, "100")];

  it("without a close of a Holding use its last one, and are listed", () => {
    const { navs, olderCloses } = navOf(held, market({ A: [100, 100, null, null, 120, null] }));

    expect(navs).toEqual(near([100, 100, 100, 100, 120, 120]));
    expect(olderCloses).toEqual([
      { symbol: "A", from: "2026-12-03", to: "2026-12-04", closeDate: "2026-12-02" },
      { symbol: "A", from: "2026-12-08", to: "2026-12-08", closeDate: "2026-12-07" },
    ]);
  });

  it("that aren't Trading Days have their entries counted on the next one", () => {
    const { navs, hasLaterEntries } = navOf([...held, dividend("2026-12-05", 100)], market({ A: [100, 100, 100, 100, 100, 100] }));

    expect(navs).toEqual(near([100, 100, 100, 100, 110, 110]));
    expect(hasLaterEntries).toBe(false);
  });

  it("after the last prices leave their entries waiting", () => {
    const { navs, hasLaterEntries } = navOf([...held, cash("2026-12-09", 1_000)], market({ A: [100, 100, 100, 100, 100, 100] }));

    expect(navs).toHaveLength(DAYS.length);
    expect(hasLaterEntries).toBe(true);
  });

  it("before any prices give no NAV", () => {
    expect(portfolioNav([cash("2026-12-09", 1_000)], market({}))).toBeNull();
  });
});

describe("the summary", () => {
  it("compares with the Benchmark from the same start, leaving gaps in its closes", () => {
    const { startDay, days, benchmarkNavs, benchmarkReturnPct } = navOf(
      [cash("2026-12-03", 1_000)],
      market({}, { benchmark: [1, 200, 210, null, 190, 220] }),
    );

    expect(startDay).toBe("2026-12-03");
    expect(days[0]).toBe("2026-12-02");
    expect(benchmarkNavs).toEqual([100, 105, null, 95, expect.closeTo(110, 6)]);
    expect(benchmarkReturnPct).toBeCloseTo(10, 6);
  });

  it("has the worst Drawdown, counted from the start too", () => {
    const contents = [cash("2026-12-02", 1_000), trade("2026-12-02", "buy", 10, "100")];

    expect(navOf(contents, market({ A: [100, 80, 100, 120, 90, 110] })).worstDrawdownPct).toBeCloseTo(25, 6);
    expect(navOf(contents, market({ A: [100, 70, 100, 120, 90, 110] })).worstDrawdownPct).toBeCloseTo(30, 6);
  });

  it("gives the return per year once a year has passed", () => {
    const contents = [cash("2024-12-02", 1_000), trade("2024-12-02", "buy", 10, "100")];
    const yearlyAt = (lastDay: string) =>
      navOf(contents, market({ A: [100, 121] }, { days: ["2024-12-02", lastDay] })).yearlyReturnPct;

    expect(yearlyAt("2025-12-01")).toBeNull();
    expect(yearlyAt("2026-12-02")).toBeCloseTo(10, 6);
  });
});
