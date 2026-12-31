import { describe, expect, it } from "vitest";
import { heldUntil, runBacktest, type BacktestMarket, type BacktestSettings, type Standing } from "../app/backtest";

/** Two Trading Days a month, plus the one before the start. */
const DAYS = ["2026-01-30", "2026-02-02", "2026-02-03", "2026-03-02", "2026-03-03", "2026-04-01", "2026-04-02"];
const [D0, FEB1, FEB2, MAR1, MAR2, APR1, APR2] = DAYS as [string, string, string, string, string, string, string];

interface Scenario {
  /** Instead of DAYS. */
  days?: string[];
  /** Symbols in rank order by ranking day, the others being far below them; a day left out repeats the one before. */
  ranks: Record<string, string[]>;
  /** What is unusual about a Security on a ranking day; a day left out repeats the one before, null is no Daily Bar. */
  standings?: Record<string, Record<string, Partial<Standing> | null>>;
  /** Price by symbol and day; a day left out repeats the one before, null is no Daily Bar. */
  prices?: Record<string, Record<string, number | null>>;
  locked?: Record<string, Record<string, "above" | "below">>;
  factors?: Record<string, { exDate: string; factor: number }[]>;
  benchmark?: Record<string, number>;
}

const UNLISTED_RANK = 99;

const latest = <T,>(byDay: Record<string, T>, day: string): T | undefined => {
  const key = Object.keys(byDay).filter((d) => d <= day).sort().at(-1);
  return key === undefined ? undefined : byDay[key];
};

function marketOf(scenario: Scenario): BacktestMarket {
  const symbols = [...new Set(Object.values(scenario.ranks).flat())];
  const priceOn = (symbol: string, day: string) => {
    const price = latest(scenario.prices?.[symbol] ?? {}, day);
    return price === undefined ? 100 : price;
  };
  return {
    rankingDay: async (day, heldIds) => {
      const ranked = latest(scenario.ranks, day)!;
      const standingOf = (symbol: string): Standing | null => {
        const unusual = latest(scenario.standings?.[symbol] ?? {}, day);
        if (unusual === null) return null;
        const place = ranked.indexOf(symbol) + 1;
        return {
          rank: place || UNLISTED_RANK,
          entryFailure: place ? null : "not above MA 200",
          leftUniverse: false,
          brokenExitLimits: [],
          ...unusual,
        };
      };
      return {
        ranking: ranked.map((s) => ({ securityId: `id-${s}`, symbol: s, name: s })),
        pastExitLimit: new Set(
          ranked.filter((s) => standingOf(s)?.brokenExitLimits.length).map((s) => `id-${s}`),
        ),
        standings: new Map(
          heldIds.flatMap((id) => {
            const standing = standingOf(id.slice(3));
            return standing ? [[id, standing] as const] : [];
          }),
        ),
      };
    },
    openingTrades: async (day) =>
      new Map(
        symbols.flatMap((s) => {
          const open = priceOn(s, day);
          return open === null ? [] : [[`id-${s}`, { open, locked: scenario.locked?.[s]?.[day] ?? null }] as const];
        }),
      ),
    histories: async (ids) =>
      new Map(
        ids.map((id) => {
          const symbol = id.slice(3);
          const closes = new Map(
            (scenario.days ?? DAYS).flatMap((day) => {
              const close = priceOn(symbol, day);
              return close === null ? [] : [[day, close] as const];
            }),
          );
          return [id, { closes, factors: scenario.factors?.[symbol] ?? [] }];
        }),
      ),
  };
}

async function run(scenario: Scenario, settings: Partial<BacktestSettings> = {}) {
  const backtest = await runBacktest(
    marketOf(scenario),
    { startDay: FEB1, endDay: APR2, stockCount: 2, exitRank: 3, trimLimit: null, seed: 2000, ...settings },
    scenario.days ?? DAYS,
    new Map(Object.entries(scenario.benchmark ?? {})),
  );
  // What was paid out and taken in must explain every rupee of the cash shown.
  const seed = settings.seed ?? 2000;
  let cash = seed;
  let realised = 0;
  const costLeft = new Map<string, number>();
  for (const month of backtest.months) {
    cash += month.sold.reduce((sum, s) => sum + s.price * s.quantity, 0);
    cash += month.trimmed.reduce((sum, t) => sum + t.amount, 0);
    cash -= month.bought.reduce((sum, b) => sum + b.amount, 0);
    expect(month.cash).toBeCloseTo(cash, 6);
    expect(month.cash).toBeGreaterThanOrEqual(0);
    const lastDay = backtest.days.filter((d) => d.startsWith(month.day.slice(0, 7))).at(-1)!;
    expect(month.value).toBe(backtest.values[backtest.days.indexOf(lastDay)]);
    if (lastDay === month.day) {
      expect(month.cash + month.held.reduce((sum, h) => sum + h.value, 0)).toBeCloseTo(month.value, 6);
    }

    // Every rupee gained or lost must be counted once, by a sale, a Trim or a Holding.
    const gainOn = (rows: { day: string; gain: number }[], on: (day: string) => boolean) =>
      rows.reduce((sum, r) => sum + (on(r.day) ? r.gain : 0), 0);
    const closed = [...month.sold, ...month.trimmed];
    const unrealised = month.held.reduce((sum, h) => sum + h.value - h.value / (1 + h.gainPct / 100), 0);
    const gained = realised + gainOn(closed, (day) => day === month.day) + unrealised;
    expect(gained).toBeCloseTo(backtest.values[backtest.days.indexOf(month.day)]! - seed, 6);
    realised += gainOn(closed, () => true);

    for (const b of month.bought) costLeft.set(`${b.symbol}:${b.day}`, b.amount);
    for (const t of month.trimmed) {
      const key = `${t.symbol}:${t.boughtOn}`;
      costLeft.set(key, costLeft.get(key)! - (t.amount - t.gain));
    }
    for (const s of month.sold) {
      expect(s.price * s.quantity - s.gain).toBeCloseTo(costLeft.get(`${s.symbol}:${s.boughtOn}`)!, 6);
    }
  }
  return backtest;
}

const nextDay = (day: string) => new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);
const symbolsOf = (rows: { symbol: string }[]) => rows.map((r) => r.symbol);

describe("runBacktest", () => {
  it("buys the best ranked with equal shares of the seed, in whole shares", async () => {
    const { months } = await run({ ranks: { [D0]: ["A", "B", "C"] }, prices: { A: { [D0]: 300 }, B: { [D0]: 70 } } });

    expect(months[0]!.bought).toMatchObject([
      { symbol: "A", day: FEB1, rank: 1, price: 300, quantity: 3, amount: 900 },
      { symbol: "B", day: FEB1, rank: 2, price: 70, quantity: 14, amount: 980 },
    ]);
    expect(months[0]!.cash).toBe(120);
  });

  it("uses the ranks of the day before, on the first day of each later month", async () => {
    const { months } = await run({ ranks: { [D0]: ["A", "B"], [FEB2]: ["B", "C", "D", "A"], [MAR1]: ["D"] } });

    expect(months[1]).toMatchObject({
      day: MAR1,
      sold: [{ symbol: "A", day: MAR1, rankWhenBought: 1, rank: 4, reason: "rank 4" }],
      bought: [{ symbol: "C", day: MAR1, rank: 2 }],
    });
  });

  it("starts mid-month and still rebalances on the next first Trading Day", async () => {
    const { months } = await run(
      { ranks: { [D0]: ["X", "Y"], [FEB1]: ["A", "B"], [FEB2]: ["C", "B"] } },
      { startDay: FEB2 },
    );

    expect(months.map((m) => [m.day, symbolsOf(m.bought)])).toEqual([[FEB2, ["A", "B"]], [MAR1, ["C"]], [APR1, []]]);
  });

  it("rebalances on the end date when that is the first Trading Day of a month", async () => {
    const { days, months } = await run({ ranks: { [D0]: ["A", "B"], [FEB2]: ["C", "D"] } }, { endDay: MAR1 });

    expect(days.at(-1)).toBe(MAR1);
    expect(symbolsOf(months[1]!.held)).toEqual(["C", "D"]);
  });

  it("keeps a Holding at the Exit Rank and sells one just below it", async () => {
    const { months } = await run({ ranks: { [D0]: ["A", "B"], [FEB2]: ["C", "D", "A", "B"] } });

    expect(symbolsOf(months[1]!.sold)).toEqual(["B"]);
    expect(months[1]!.held).toMatchObject([{ symbol: "A", rank: 3 }, { symbol: "C", rank: 1 }]);
  });

  describe("sells a Holding", () => {
    const ranks = { [D0]: ["A", "B"], [FEB2]: ["B", "C", "D"] };
    const judge = async (standing: Partial<Standing> | null, exitRank: number | null = 3) =>
      (await run({ ranks, standings: { A: { [D0]: {}, [FEB2]: standing } } }, { exitRank })).months[1]!;

    it("outside the Screen Result only by the place its Factor takes there", async () => {
      const kept = await judge({ rank: 3, entryFailure: "Beta 1.3, max 1.25" });
      expect(kept.sold).toEqual([]);
      expect(kept.held[0]).toMatchObject({ symbol: "A", rank: 3, entryFailure: "Beta 1.3, max 1.25", saleWaiting: false });

      expect((await judge({ rank: 4 })).sold).toMatchObject([{ symbol: "A", rank: 4, reason: "rank 4" }]);
    });

    it("at any rank only when there is an Exit Rank", async () => {
      expect((await judge({ rank: 500 }, null)).sold).toEqual([]);
    });

    it("without a value to rank by only when there is an Exit Rank", async () => {
      expect((await judge({ rank: null })).sold).toMatchObject([{ rank: null, reason: "no value to rank by" }]);
      expect((await judge({ rank: null }, null)).sold).toEqual([]);
    });

    it("that left the Universe, even without an Exit Rank", async () => {
      expect((await judge({ leftUniverse: true }, null)).sold).toMatchObject([{ reason: "left the Universe" }]);
    });

    it("for every rule it breaks", async () => {
      const { sold } = await judge({ rank: 9, brokenExitLimits: ["not above MA 100", "Beta 2, max 1"] });
      expect(sold).toMatchObject([{ reason: "rank 9 · not above MA 100 · Beta 2, max 1" }]);
    });

    it("but not for missing the ranking day", async () => {
      const { sold, held } = await judge(null);
      expect(sold).toEqual([]);
      expect(held[0]).toMatchObject({ symbol: "A", rank: null, entryFailure: "didn’t trade on the ranking day" });
    });
  });

  it("keeps a sale waiting when the Holding misses the next ranking day too", async () => {
    const { months } = await run({
      ranks: { [D0]: ["A", "B"], [FEB2]: ["B", "C"] },
      standings: { A: { [D0]: {}, [MAR2]: null } },
      locked: { A: { [MAR1]: "below", [MAR2]: "below" } },
    });

    expect(months[2]).toMatchObject({ sold: [{ symbol: "A", day: APR1, reason: "rank 99" }], notes: [] });
  });

  it("skips a Security already past an Exit Limit, at a Rebalance and when replacing a delayed sale", async () => {
    const past = { brokenExitLimits: ["Volatility 1y (%) 70, max 60"] };
    const { months } = await run({
      ranks: { [D0]: ["HOT", "A", "B"], [FEB2]: ["B", "C"], [MAR1]: ["C", "D", "B"] },
      standings: { HOT: { [D0]: past }, C: { [D0]: past } },
      locked: { A: { [MAR1]: "below" } },
    });

    expect(months[0]).toMatchObject({
      bought: [{ symbol: "A", rank: 2 }, { symbol: "B", rank: 3 }],
      notes: [{ kind: "skipped", day: FEB1, reason: "pastExitLimit", symbols: ["HOT"] }],
    });
    expect(months[1]!.bought).toMatchObject([{ symbol: "D", day: MAR2, rank: 2 }]);
    expect(months[1]!.notes).toContainEqual({ kind: "skipped", day: MAR2, reason: "pastExitLimit", symbols: ["C"] });
  });

  it("splits the cash across the empty places and leaves other Holdings alone", async () => {
    const { months } = await run(
      { ranks: { [D0]: ["A", "B", "C"], [FEB2]: ["C", "D", "E"] }, prices: { A: { [D0]: 100, [MAR1]: 160 } } },
      { stockCount: 3, exitRank: 4, seed: 3000 },
    );

    // 10 × 160 + 10 × 100 = 2600 over two places.
    expect(months[1]!.bought).toMatchObject([{ symbol: "D", quantity: 13 }, { symbol: "E", quantity: 13 }]);
    expect(months[1]!.held).toContainEqual(expect.objectContaining({ symbol: "C", quantity: 10 }));
  });

  it("keeps an unfilled place's share in cash until the next Rebalance", async () => {
    const { months } = await run({ ranks: { [D0]: ["A"], [FEB2]: ["A", "B"] } });

    expect(months[0]).toMatchObject({ cash: 1000, notes: [{ kind: "placesEmpty", count: 1 }] });
    expect(months[1]!.bought).toMatchObject([{ symbol: "B", quantity: 10 }]);
  });

  it("skips to the next ranked Security when one is locked, not traded or too dear", async () => {
    const { months } = await run({
      ranks: { [D0]: ["LOCK", "GONE", "DEAR", "LOW", "OK"] },
      prices: { GONE: { [D0]: null }, DEAR: { [D0]: 1001 } },
      locked: { LOCK: { [FEB1]: "above" }, LOW: { [FEB1]: "below" } },
    }, { exitRank: 9 });

    expect(months[0]!.bought).toMatchObject([{ symbol: "LOW", rank: 4 }, { symbol: "OK", rank: 5 }]);
    expect(months[0]!.notes).toEqual([
      { kind: "skipped", day: FEB1, reason: "locked", symbols: ["LOCK"] },
      { kind: "skipped", day: FEB1, reason: "notTraded", symbols: ["GONE"] },
      { kind: "skipped", day: FEB1, reason: "tooDear", symbols: ["DEAR"] },
    ]);
  });

  it("makes a delayed sale and buys its replacement on the first day it can, on the ranks before that day", async () => {
    const { months } = await run({
      ranks: { [D0]: ["A", "B"], [FEB2]: ["B", "C"], [MAR1]: ["A", "B", "D"] },
      prices: { A: { [D0]: 100, [MAR1]: 95, [MAR2]: 90 } },
      locked: { A: { [MAR1]: "below" } },
    });

    expect(months[1]).toMatchObject({
      held: [{ symbol: "A", saleWaiting: true }, { symbol: "B", saleWaiting: false }],
      sold: [{ symbol: "A", day: MAR2, price: 90, reason: "rank 99" }],
      // A ranks first again that day, but isn't bought straight back.
      bought: [{ symbol: "D", day: MAR2, rank: 3, quantity: 9 }],
      notes: [{ kind: "saleDelayed", day: MAR1, symbol: "A", reason: "locked" }],
    });
  });

  it("judges a sale still waiting at the next Rebalance on its new rank", async () => {
    const waiting = { A: { [MAR1]: "below", [MAR2]: "below" } } as const;
    const ranks = { [D0]: ["A", "B"], [FEB2]: ["B", "C"] };

    const kept = await run({ ranks: { ...ranks, [MAR2]: ["B", "A"] }, locked: waiting });
    expect(kept.months[2]).toMatchObject({ sold: [], notes: [{ kind: "saleCancelled", day: APR1, symbol: "A" }] });

    const sold = await run({ ranks: { ...ranks, [MAR2]: ["B", "C", "D", "A"] }, locked: waiting });
    expect(sold.months[2]!.sold).toMatchObject([{ symbol: "A", day: APR1, reason: "rank 4" }]);
  });

  it("multiplies the quantity on an ex-date, without a gain or a fall", async () => {
    const backtest = await run({
      ranks: { [D0]: ["A", "B"], [MAR2]: ["B", "C"] },
      prices: { A: { [D0]: 100, [MAR1]: 20 } },
      // An ex-date that isn't a Trading Day counts from the next one.
      factors: { A: [{ exDate: "2026-02-28", factor: 5 }] },
    });

    expect(backtest.values).toEqual([2000, 2000, 2000, 2000, 2000, 2000]);
    expect(backtest.months[1]!.notes).toEqual([
      { kind: "quantityChanged", day: MAR1, symbol: "A", factor: 5, from: 10, to: 50 },
    ]);
    expect(backtest.months[2]!.sold).toMatchObject([
      { symbol: "A", boughtAt: 100, boughtQuantity: 10, price: 20, quantity: 50, gain: 0, gainPct: 0 },
    ]);
  });

  it("keeps the last close of a Holding that stops trading, even through a split", async () => {
    const { values, months } = await run(
      {
        ranks: { [D0]: ["A", "B"], [FEB2]: ["B", "C"] },
        prices: { A: { [D0]: 100, [FEB2]: 110, [MAR1]: null } },
        factors: { A: [{ exDate: MAR1, factor: 2 }] },
      },
      { endDay: MAR2 },
    );

    expect(values.at(-1)).toBe(2100);
    expect(months[1]!.held[0]).toMatchObject({ symbol: "A", value: 1100, saleWaiting: true, lastTradedOn: FEB2 });
    expect(months[1]!.notes).toContainEqual({ kind: "saleDelayed", day: MAR1, symbol: "A", reason: "notTraded" });
  });

  describe("sells a Holding that has stopped trading for good", () => {
    const ranks = { [D0]: ["A", "B"], [FEB2]: ["B", "C"] };

    it("at its last close, through a split, and buys its replacement", async () => {
      const { months } = await run({
        ranks,
        prices: { A: { [D0]: 100, [FEB2]: 110, [MAR1]: null } },
        factors: { A: [{ exDate: MAR1, factor: 2 }] },
      });

      expect(months[2]).toMatchObject({
        sold: [{ symbol: "A", day: APR1, price: 55, quantity: 20, gain: 100, reason: "stopped trading, last close 3 Feb 2026" }],
        bought: [{ symbol: "C", day: APR1, rank: 2 }],
      });
    });

    it("even when no other rule would sell it", async () => {
      const { months } = await run(
        {
          ranks: { [D0]: ["A", "B"] },
          standings: { A: { [D0]: {}, [FEB2]: null } },
          prices: { A: { [D0]: 100, [FEB2]: null } },
        },
        { exitRank: null },
      );

      expect(months[1]).toMatchObject({ sold: [], notes: [] });
      expect(months[2]!.sold).toMatchObject([{ symbol: "A", reason: "stopped trading, last close 2 Feb 2026" }]);
    });

    it("only when its last Daily Bar is more than 30 calendar days before the Rebalance", async () => {
      const ranks = { [D0]: ["A", "B"], [MAR2]: ["B"] };
      const prices = (lastDay: string) => ({ A: { [D0]: 100, [lastDay]: 100, [nextDay(lastDay)]: null } });

      const after30 = await run({ ranks, prices: prices(MAR1) });
      expect(after30.months[2]!.sold).toEqual([]);

      const mar1 = "2026-03-01"; // 31 days before APR1
      const days = [D0, FEB1, FEB2, mar1, MAR2, APR1, APR2];
      const after31 = await run({ days, ranks, prices: prices(mar1) });
      expect(after31.months[2]!.sold).toMatchObject([{ symbol: "A", day: APR1, price: 100 }]);
    });

    it("not when it trades again on the day of the Rebalance", async () => {
      const { months } = await run({ ranks, prices: { A: { [D0]: 100, [FEB2]: null, [APR1]: 70 } } });

      expect(months[2]!.sold).toMatchObject([{ symbol: "A", day: APR1, price: 70, reason: "rank 99" }]);
    });

    it("and can buy it again once it trades and qualifies", async () => {
      const days = [...DAYS, "2026-05-04", "2026-05-05"];
      const { months } = await run(
        { days, ranks: { ...ranks, [APR2]: ["A", "B"] }, prices: { A: { [D0]: 100, [FEB2]: null, [APR2]: 80 } } },
        { endDay: "2026-05-05", exitRank: 2 },
      );

      expect(symbolsOf(months[2]!.sold)).toEqual(["A"]);
      expect(months[3]!.bought).toMatchObject([{ symbol: "A", day: "2026-05-04", price: 80 }]);
    });
  });

  describe("trims a Holding", () => {
    /** Four Holdings of 10 shares at 100, so 25% each, and nothing to replace them with. */
    const ranks = { [D0]: ["A", "B", "C", "D"] };
    const settings = { stockCount: 4, exitRank: 9, seed: 4000, trimLimit: 40 };

    it("above the Trim Limit back to it or just under, and leaves one at it alone", async () => {
      const marchWith = async (price: number) =>
        (await run({ ranks, prices: { A: { [D0]: 100, [MAR1]: price } } }, settings)).months[1]!;

      expect((await marchWith(199)).trimmed).toEqual([]);
      expect((await marchWith(200)).trimmed).toEqual([]);
      // 2100 of 5100, and the limit is 2040: 9 shares are 1890.
      const { trimmed, held, cash } = await marchWith(210);
      expect(trimmed).toMatchObject([
        { symbol: "A", day: MAR1, boughtOn: FEB1, boughtAt: 100, price: 210, quantity: 1, amount: 210, gain: 110 },
      ]);
      expect(trimmed[0]!.shareBefore).toBeCloseTo(41.18, 2);
      expect(trimmed[0]!.shareAfter).toBeCloseTo(37.06, 2);
      expect(trimmed[0]!.gainPct).toBeCloseTo(110, 6);
      expect(held[0]).toMatchObject({ symbol: "A", quantity: 9, value: 1890 });
      expect(cash).toBe(210);
    });

    it("never without a Trim Limit", async () => {
      const { months } = await run({ ranks, prices: { A: { [D0]: 100, [MAR1]: 900 } } }, { ...settings, trimLimit: null });
      expect(months[1]).toMatchObject({ trimmed: [], cash: 0 });
    });

    it("along with others, all measured against the same value", async () => {
      const { months } = await run(
        { ranks, prices: { A: { [D0]: 100, [MAR1]: 400 }, B: { [D0]: 100, [MAR1]: 400 } } },
        { ...settings, trimLimit: 30 },
      );
      // 30% of 10,000 is 3000, or 7.5 shares.
      expect(months[1]!.trimmed).toMatchObject([{ symbol: "A", quantity: 3 }, { symbol: "B", quantity: 3 }]);
      expect(months[1]!.cash).toBe(2400);
    });

    it("at each Rebalance it is above the limit, but not between them", async () => {
      const { months, tradeCount, profitableSalesPct } = await run(
        { ranks, prices: { A: { [D0]: 100, [FEB2]: 300, [APR1]: 900 } } },
        settings,
      );
      // 6000 × 40% is 8 shares at 300, then 10,800 × 40% is 4.8 shares at 900.
      expect(months.map((m) => m.trimmed.map((t) => [t.day, t.quantity, t.gain]))).toEqual([
        [],
        [[MAR1, 2, 400]],
        [[APR1, 4, 3200]],
      ]);
      expect(months[2]!.held[0]!.gainPct).toBeCloseTo(800, 6);
      expect(tradeCount).toBe(6);
      expect(profitableSalesPct).toBeNull();
    });

    it("not when it is being sold, or waiting to be", async () => {
      const scenario = { ranks: { ...ranks, [FEB2]: ["B", "C", "D"] }, prices: { A: { [D0]: 100, [MAR1]: 900 } } };
      const sold = await run(scenario, settings);
      expect(sold.months[1]).toMatchObject({ trimmed: [], sold: [{ symbol: "A", quantity: 10 }] });

      const waiting = await run({ ...scenario, locked: { A: { [MAR1]: "below" } } }, settings);
      expect(waiting.months[1]).toMatchObject({
        trimmed: [],
        sold: [{ symbol: "A", day: MAR2, quantity: 10 }],
        notes: expect.arrayContaining([{ kind: "saleDelayed", day: MAR1, symbol: "A", reason: "locked" }]),
      });
    });

    it("and puts the money into that Rebalance's purchases, each held to the limit", async () => {
      const { months } = await run(
        {
          ranks: { ...ranks, [FEB2]: ["A", "B", "C", "E"] },
          prices: { A: { [D0]: 100, [MAR1]: 700 }, E: { [D0]: 10 } },
        },
        settings,
      );
      // 40% of 10,000 is 5 shares of A. The 5000 of cash would all go to E.
      expect(months[1]).toMatchObject({
        sold: [{ symbol: "D" }],
        trimmed: [{ symbol: "A", quantity: 5, amount: 3500 }],
        bought: [{ symbol: "E", quantity: 400, amount: 4000 }],
        cash: 500,
      });
    });

    it("and holds the replacement of a delayed sale to the limit too", async () => {
      const { months } = await run(
        {
          ranks: { ...ranks, [FEB2]: ["B", "C", "D", "E"] },
          prices: { A: { [D0]: 100, [MAR1]: 700 }, E: { [D0]: 10 } },
          locked: { A: { [MAR1]: "below" } },
        },
        settings,
      );
      expect(months[1]).toMatchObject({
        sold: [{ symbol: "A", day: MAR2, quantity: 10 }],
        bought: [{ symbol: "E", day: MAR2, amount: 4000 }],
        cash: 3000,
      });
    });

    it.each([
      ["locked", { locked: { A: { [MAR1]: "below" } } }, 300],
      ["notTraded", {}, null],
    ] as const)("only at the next Rebalance when it is %s", async (reason, unusual, marchOpen) => {
      const { months } = await run(
        { ranks, prices: { A: { [D0]: 100, [FEB2]: 300, [MAR1]: marchOpen, [MAR2]: 300 } }, ...unusual },
        settings,
      );
      expect(months[1]).toMatchObject({ trimmed: [], notes: [{ kind: "aboveTrimLimit", day: MAR1, symbol: "A", reason }] });
      expect(months[2]).toMatchObject({ trimmed: [{ symbol: "A", day: APR1, quantity: 2 }], notes: [] });
    });

    it("but judges it afresh at that Rebalance", async () => {
      const { months } = await run(
        { ranks, prices: { A: { [D0]: 100, [MAR1]: 300, [MAR2]: 150 } }, locked: { A: { [MAR1]: "below" } } },
        settings,
      );
      expect(months[2]).toMatchObject({ trimmed: [], notes: [] });
    });

    it("but never its last share", async () => {
      const { months } = await run(
        { ranks: { [D0]: ["A", "B", "C", "D"] }, prices: { A: { [D0]: 900, [MAR1]: 2500 } } },
        settings,
      );
      expect(months[1]).toMatchObject({
        trimmed: [],
        notes: [{ kind: "aboveTrimLimit", day: MAR1, symbol: "A", reason: "lastShare" }],
      });
      expect(months[1]!.held[0]).toMatchObject({ symbol: "A", quantity: 1 });
    });

    it("and counts only the shares left when it is sold", async () => {
      const { months } = await run(
        {
          ranks: { ...ranks, [MAR2]: ["B", "C", "D"] },
          prices: { A: { [D0]: 100, [MAR1]: 300, [APR1]: 200 } },
        },
        settings,
      );
      expect(months[1]!.trimmed).toMatchObject([{ quantity: 2, gain: 400 }]);
      expect(months[2]!.sold).toMatchObject([{ symbol: "A", boughtQuantity: 8, quantity: 8, gain: 800, gainPct: 100 }]);
    });

    it("before and after a split without losing track of the cost", async () => {
      const splitOn = (exDate: string) =>
        run(
          {
            ranks: { ...ranks, [MAR2]: ["B", "C", "D"] },
            prices: { A: { [D0]: 100, [FEB2]: exDate === FEB2 ? 60 : 300, [MAR2]: 60 } },
            factors: { A: [{ exDate, factor: 5 }] },
          },
          settings,
        );

      // 2400 of 6000 is 40 shares at 60 after the split, or 8 at 300 before it.
      const before = await splitOn(FEB2);
      expect(before.months[1]!.trimmed).toMatchObject([{ quantity: 10, amount: 600, gain: 400 }]);
      const after = await splitOn(MAR2);
      expect(after.months[1]!.trimmed).toMatchObject([{ quantity: 2, amount: 600, gain: 400 }]);
      for (const { months } of [before, after]) {
        expect(months[2]!.sold).toMatchObject([{ boughtQuantity: 8, quantity: 40, gain: 1600, gainPct: 200 }]);
      }
    });
  });

  it("names the largest Holding at any day's close", async () => {
    const { largestHolding } = await run({
      ranks: { [D0]: ["A", "B"] },
      prices: { A: { [D0]: 100, [FEB2]: 300, [MAR1]: 100 } },
    });
    expect(largestHolding).toEqual({ symbol: "A", day: FEB2, share: 75 });

    expect((await run({ ranks: { [D0]: [] } })).largestHolding).toBeNull();
  });

  it("summarises the run against the Benchmark", async () => {
    const backtest = await run({
      ranks: { [D0]: ["A", "B"], [MAR2]: ["C", "D"] },
      prices: { A: { [D0]: 100, [FEB2]: 200, [MAR1]: 140, [APR1]: 150 }, B: { [D0]: 100, [APR1]: 90 } },
      benchmark: { [D0]: 100, [FEB1]: 101, [FEB2]: 110, [MAR1]: 99, [APR1]: 121, [APR2]: 121 },
    });

    expect(backtest).toMatchObject({ finalValue: 2400, tradeCount: 6, profitableSalesPct: 50 });
    expect(backtest.returnPct).toBeCloseTo(20);
    expect(backtest.benchmarkReturnPct).toBeCloseTo(21);
    expect(backtest.worstFallPct).toBeCloseTo(20); // 3000 to 2400
    expect(backtest.months.map((m) => Math.round(m.returnPct))).toEqual([50, -20, 0]);
    expect(backtest.months.map((m) => Math.round(m.benchmarkReturnPct!))).toEqual([10, -10, 22]);
  });
});

describe("heldUntil", () => {
  it("is the day that purchase was sold, or the last day if it never was", async () => {
    // A is sold in March and bought again in April.
    const backtest = await run(
      { ranks: { [D0]: ["A", "B"], [FEB2]: ["B", "C"], [MAR2]: ["B", "A"] } },
      { exitRank: 2 },
    );
    const until = heldUntil(backtest);

    expect(until("A", FEB1)).toBe(MAR1);
    expect(until("A", APR1)).toBe(APR2);
    expect(until("B", FEB1)).toBe(APR2);
  });
});
