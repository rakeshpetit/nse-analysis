import { describe, expect, it } from "vitest";
import { runBacktest, type OpeningTrade, type RankingDay, type SecurityHistory, type Standing } from "../app/backtest";
import type { EntryContent, HeldQuantity, Trade } from "../app/portfolio";
import {
  comparePlan,
  makePlan,
  planWarnings,
  purchasesNow,
  salesStillWaiting,
  tradesSince,
  type PlanHolding,
  type PlanInputs,
  type RebalancePlan,
} from "../app/rebalancePlan";
import { SHARPE_MOMENTUM } from "../app/screens";
import type { Strategy } from "../app/strategy";

const DATA_DAY = "2026-11-30";
const TRADE_DAY = "2026-12-01";

const strategy = (rules: Partial<Strategy> = {}): Strategy => ({
  backtestPath: "/screens/sharpe-momentum/backtest",
  screen: SHARPE_MOMENTUM,
  exitLimits: { limits: {} },
  stockCount: 2,
  exitRank: 3,
  trimLimit: null,
  ...rules,
});

/** `unusual` is about Holdings: null didn't trade that day. The others are kept. */
function rankingDayOf(ranked: string[], held: string[], unusual: Record<string, Partial<Standing> | null> = {}): RankingDay {
  return {
    ranking: ranked.map((s) => ({ securityId: `id_${s}`, symbol: s, name: s })),
    pastExitLimit: new Set(),
    standings: new Map(
      held.flatMap((s): [string, Standing][] => {
        if (unusual[s] === null) return [];
        const rank = ranked.indexOf(s) + 1 || 99;
        return [[`id_${s}`, { rank, entryFailure: null, leftUniverse: false, brokenExitLimits: [], ...unusual[s] }]];
      }),
    ),
  };
}

const holding = (symbol: string, quantity: number, more: Partial<PlanHolding> = {}): PlanHolding => ({
  securityId: `id_${symbol}`,
  symbol,
  name: symbol,
  quantity,
  price: 100,
  lastTradedOn: DATA_DAY,
  waitingSaleReason: null,
  ...more,
});

interface Scenario extends Partial<Omit<PlanInputs, "strategy" | "closes" | "rankingDay">> {
  rules?: Partial<Strategy>;
  ranked: string[];
  unusual?: Record<string, Partial<Standing> | null>;
  /** 100 for the others; null didn't trade. */
  closes?: Record<string, number | null>;
}

function planOf({ rules, ranked, unusual, closes = {}, holdings = [], ...inputs }: Scenario): RebalancePlan {
  const symbols = [...new Set([...ranked, ...holdings.map((h) => h.symbol)])];
  return makePlan({
    strategy: strategy(rules),
    scope: "rebalance",
    dataDay: DATA_DAY,
    madeAt: "2026-11-30T14:00:00.000Z",
    cashPaise: 0,
    cashHeldBackPct: 0,
    rankingDay: rankingDayOf(ranked, holdings.map((h) => h.symbol), unusual),
    closes: new Map(symbols.flatMap((s) => (closes[s] === null ? [] : [[`id_${s}`, closes[s] ?? 100]]))),
    tradesBefore: [],
    warnings: [],
    ...inputs,
    holdings: holdings.map((h) => ({ ...h, price: closes[h.symbol] ?? h.price })),
  });
}

const quantities = (lines: { symbol: string; quantity: number }[]) => lines.map((l) => [l.symbol, l.quantity]);

function entry(trades: [Trade["side"], string, number, number?][], date = TRADE_DAY): EntryContent {
  return {
    kind: "trades",
    date,
    charges: {},
    trades: trades.map(([side, symbol, quantity, price = 100]) => ({
      side, symbol, securityId: `id_${symbol}`, quantity, priceTenThousandths: price * 10_000,
    })),
  };
}
const held = (...rows: [string, number][]): HeldQuantity[] =>
  rows.map(([symbol, quantity]) => ({ symbol, securityId: `id_${symbol}`, quantity }));

describe("making a plan", () => {
  it("splits the cash equally over the best ranked for a first purchase, and lists the next few", () => {
    const plan = planOf({ cashPaise: 100_050, ranked: ["A", "B", "C", "D"], closes: { B: 120 } });
    expect(plan.sales).toEqual([]);
    expect(quantities(plan.purchases)).toEqual([["A", 5], ["B", 4]]);
    expect(plan.purchases[1]).toMatchObject({ rank: 2, price: 120, amount: 480 });
    expect(quantities(plan.nextRanked)).toEqual([["C", 5], ["D", 5]]);
    expect(plan.cashLeft).toBeCloseTo(20.5);
  });

  it("holds back part of the cash", () => {
    const plan = planOf({ cashPaise: 100_000, cashHeldBackPct: 1, ranked: ["A", "B"] });
    expect(quantities(plan.purchases)).toEqual([["A", 4], ["B", 4]]);
    expect(plan.cashLeft).toBe(200);
  });

  it("sells what breaks a rule and buys its replacement with the money", () => {
    const plan = planOf({ holdings: [holding("A", 5), holding("X", 7)], ranked: ["A", "B"], closes: { X: 90 } });
    expect(plan.sales).toMatchObject([{ symbol: "X", quantity: 7, price: 90, amount: 630, reason: "rank 99" }]);
    expect(quantities(plan.purchases)).toEqual([["B", 6]]);
    expect(plan.cashLeft).toBe(30);
  });

  it("trims a Holding above the Trim Limit, and leaves the money as cash with no empty place", () => {
    const plan = planOf({ rules: { trimLimit: 60 }, holdings: [holding("A", 80), holding("B", 20)], ranked: ["A", "B", "C"] });
    expect(plan.trims).toMatchObject([{ symbol: "A", quantity: 20, amount: 2000, shareBefore: 80, shareAfter: 60 }]);
    expect(plan.purchases).toEqual([]);
    expect(plan.cashLeft).toBe(2000);
  });

  it("leaves added money as cash when no place is empty", () => {
    const plan = planOf({ cashPaise: 500_000, holdings: [holding("A", 5), holding("B", 5)], ranked: ["A", "B", "C"] });
    expect(plan).toMatchObject({ sales: [], trims: [], purchases: [], nextRanked: [], cashLeft: 5000 });
  });

  it("buys nothing when cash is below zero", () => {
    const plan = planOf({ cashPaise: -100, holdings: [holding("A", 5)], ranked: ["A", "B"] });
    expect(plan.purchases).toEqual([]);
    expect(plan.notes).toContainEqual({ kind: "placesEmpty", count: 1 });
  });

  it("lists a sale of a Holding that didn't trade, without spending its money or filling its place", () => {
    const waiting = holding("X", 5, { waitingSaleReason: "rank 60", lastTradedOn: "2026-11-27" });
    const plan = planOf({
      holdings: [holding("A", 5), waiting], ranked: ["A", "B"], unusual: { X: null }, closes: { X: null },
    });
    expect(plan.sales).toMatchObject([{ symbol: "X", reason: "rank 60", tradedOnDataDay: false, isWaiting: true }]);
    expect(plan.purchases).toEqual([]);
  });

  it("lists a Holding that stopped trading for good, without spending money that may never come", () => {
    const plan = planOf({
      holdings: [holding("X", 10, { lastTradedOn: "2026-10-29" })],
      ranked: ["A", "B"], rules: { stockCount: 1, exitRank: 3 }, unusual: { X: null }, closes: { X: null },
    });
    expect(plan.sales).toMatchObject([{ symbol: "X", reason: "stopped trading, last close 29 Oct 2026", tradedOnDataDay: false }]);
    expect(plan.purchases).toEqual([]);
  });

  it("judges a sale still waiting again, and cancels it when the Holding passes", () => {
    const waiting = holding("X", 5, { waitingSaleReason: "rank 60" });
    const plan = planOf({ holdings: [waiting], ranked: ["A", "X"] });
    expect(plan.sales).toEqual([]);
    expect(plan.notes).toContainEqual({ kind: "saleCancelled", symbol: "X" });
  });

  it("keeps a Holding it can't judge, and says so", () => {
    const plan = planOf({ holdings: [holding("X", 5, { lastTradedOn: "2026-11-27" })], ranked: ["A"], unusual: { X: null }, closes: { X: null } });
    expect(plan.sales).toEqual([]);
    expect(plan.notes).toContainEqual({ kind: "notJudged", symbol: "X" });
  });

  it("between Rebalances sells only what is waiting, never trims, and fills the empty places", () => {
    const plan = planOf({
      scope: "betweenRebalances",
      rules: { stockCount: 4, exitRank: 5, trimLimit: 50 },
      holdings: [holding("BAD", 90), holding("X", 5, { waitingSaleReason: "rank 60" })],
      ranked: ["A", "X"],
    });
    expect(plan.sales).toMatchObject([{ symbol: "X", isWaiting: true, tradedOnDataDay: true }]);
    expect(plan.trims).toEqual([]);
    // X was just sold, so it isn't bought back.
    expect(quantities(plan.purchases)).toEqual([["A", 1]]);
  });

  it("isn't changed by later changes to what it was made from", () => {
    const rankingDay = rankingDayOf(["A", "B"], []);
    const rules = strategy();
    const plan = makePlan({
      strategy: rules, scope: "rebalance", dataDay: DATA_DAY, madeAt: "", cashPaise: 100_000, cashHeldBackPct: 0, holdings: [],
      rankingDay, closes: new Map([["id_A", 100], ["id_B", 100]]), tradesBefore: [], warnings: [],
    });
    const asShown = JSON.stringify(plan);
    rankingDay.ranking.reverse();
    rules.stockCount = 30;
    expect(JSON.stringify(plan)).toBe(asShown);
  });
});

describe("a plan and a Backtest", () => {
  const DAYS = ["2026-10-30", "2026-11-02", DATA_DAY, TRADE_DAY];
  const cases: { name: string; november: string[]; december: string[]; prices: Record<string, number | null>; rules?: Partial<Strategy>; unusual?: Record<string, Partial<Standing> | null> }[] = [
    { name: "a sale and its replacement", november: ["A", "B", "C"], december: ["C", "A"], prices: { A: 130, C: 70 } },
    { name: "a Trim whose money is spent", november: ["A", "B", "C"], december: ["A", "C"], prices: { A: 900, B: 80 }, rules: { trimLimit: 60 } },
    { name: "a skipped purchase", november: ["A", "B"], december: ["C", "D", "E", "A"], prices: { C: null, D: 9_000 }, rules: { exitRank: 4 } },
    { name: "a sale that can't be made", november: ["A", "B"], december: ["C", "D"], prices: { B: null } },
    { name: "a Holding that wasn't ranked", november: ["A", "B"], december: ["C"], prices: {}, unusual: { A: null } },
    { name: "Exit Limits and no Exit Rank", november: ["A", "B"], december: ["C"], prices: { A: 110 }, rules: { exitRank: null }, unusual: { B: { brokenExitLimits: ["Beta 2, max 1"] } } },
    { name: "nothing to do", november: ["A", "B"], december: ["B", "A", "C"], prices: { A: 101 } },
  ];
  it.each(cases)("do the same trades: $name", async ({ november, december, prices, rules, unusual = {} }) => {
    const followed = strategy(rules);
    const symbols = [...new Set([...november, ...december])];
    const priceOn = (symbol: string, day: string) => (day === TRADE_DAY && symbol in prices ? prices[symbol]! : 100);
    const heldBefore = { symbols: [] as string[] };
    const decemberRanking = (ids: string[]) => {
      heldBefore.symbols = ids.map((id) => id.slice(3));
      return rankingDayOf(december, heldBefore.symbols, unusual);
    };
    const backtest = await runBacktest(
      {
        rankingDay: async (day, ids) => (day === DATA_DAY ? decemberRanking(ids) : rankingDayOf(november, [])),
        openingTrades: async (day) =>
          new Map(symbols.flatMap((s): [string, OpeningTrade][] => (priceOn(s, day) === null ? [] : [[`id_${s}`, { open: priceOn(s, day)!, locked: null }]]))),
        histories: async (ids) =>
          new Map(ids.map((id): [string, SecurityHistory] => [id, { closes: new Map(DAYS.slice(0, 3).map((d) => [d, 100])), factors: [] }])),
      },
      { startDay: DAYS[1]!, endDay: TRADE_DAY, seed: 10_050, stockCount: followed.stockCount, exitRank: followed.exitRank, trimLimit: followed.trimLimit },
      DAYS,
      new Map(),
    );
    const [first, rebalance] = backtest.months as [(typeof backtest.months)[0], (typeof backtest.months)[0]];

    const plan = planOf({
      rules,
      ranked: december,
      unusual,
      closes: prices,
      cashPaise: first.cash * 100,
      holdings: first.held.map((h) => holding(h.symbol, h.quantity)),
    });

    const expected = plan.sales.filter((s) => s.tradedOnDataDay);
    expect(expected.map((s) => [s.symbol, s.quantity, s.price, s.reason])).toEqual(
      rebalance.sold.map((s) => [s.symbol, s.quantity, s.price, s.reason]),
    );
    expect(plan.trims.map((t) => [t.symbol, t.quantity, t.shareAfter])).toEqual(
      rebalance.trimmed.map((t) => [t.symbol, t.quantity, t.shareAfter]),
    );
    expect(plan.purchases.map((p) => [p.symbol, p.rank, p.quantity, p.price])).toEqual(
      rebalance.bought.map((b) => [b.symbol, b.rank, b.quantity, b.price]),
    );
    expect(plan.cashLeft).toBeCloseTo(rebalance.cash, 6);
  });
});

describe("after the plan", () => {
  const salePlan = () =>
    planOf({ holdings: [holding("A", 5), holding("X", 10)], ranked: ["A", "B", "C", "D"], cashPaise: 0 });

  it("sets the trades entered beside those planned", () => {
    const plan = salePlan();
    const entered = tradesSince(plan, [entry([["sell", "X", 10, 95], ["buy", "C", 9]]), entry([["buy", "OTHER", 1]])], null);
    expect(comparePlan(plan, entered)).toMatchObject([
      { key: "sell:id_X", planned: 10, entered: { quantity: 10, valuePaise: 95_000 }, isDifferent: false },
      { key: "buy:id_B", planned: 10, entered: null, isDifferent: true },
      { key: "buy:id_C", planned: 0, entered: { quantity: 9 }, isDifferent: true, canSkip: true },
      { key: "buy:id_D", planned: 0, entered: null, isDifferent: false, canSkip: true },
      { key: "buy:id_OTHER", planned: 0, entered: { quantity: 1 }, isDifferent: true, canSkip: false },
    ]);
  });

  it("counts a trade for one plan only", () => {
    const morning = entry([["sell", "X", 10]]);
    const first = salePlan();
    const second = { ...salePlan(), tradesBefore: tradesSince(first, [morning], null) };
    const evening = [entry([["sell", "X", 10], ["buy", "B", 9]])];
    expect(tradesSince(first, evening, second)).toMatchObject([{ key: "sell:id_X", quantity: 10 }]);
    expect(tradesSince(second, evening, null)).toMatchObject([{ key: "buy:id_B", quantity: 9 }]);
  });

  it("works the purchases out again from the sales entered", () => {
    const plan = salePlan();
    const now = purchasesNow(plan, {
      entered: tradesSince(plan, [entry([["sell", "X", 10, 80]])], null),
      held: held(["A", 5]), cashPaise: 80_000, valuePaise: 130_000, notDoing: new Set(),
    })!;
    expect(quantities(now.purchases)).toEqual([["B", 8]]);
  });

  it("counts a sale entered after the plan once, even one from the day of its data", () => {
    const plan = salePlan();
    const entered = tradesSince(plan, [entry([["sell", "X", 10]], DATA_DAY)], null);
    const now = purchasesNow(plan, {
      entered, held: held(["A", 5]), cashPaise: 100_000, valuePaise: 150_000, notDoing: new Set(),
    })!;
    expect(quantities(now.purchases)).toEqual([["B", 10]]);
  });

  it("doesn't expect money from a sale of what is no longer held", () => {
    const now = purchasesNow(salePlan(), {
      entered: [], held: held(["A", 5]), cashPaise: 100_000, valuePaise: 150_000, notDoing: new Set(),
    })!;
    expect(quantities(now.purchases)).toEqual([["B", 10]]);
  });

  it("still expects the sales when only a purchase has been entered", () => {
    const plan = planOf({ holdings: [holding("X", 10), holding("Y", 10)], ranked: ["A", "B"], cashPaise: 0 });
    const now = purchasesNow(plan, {
      entered: tradesSince(plan, [entry([["buy", "A", 10]])], null),
      held: held(["X", 10], ["Y", 10], ["A", 10]), cashPaise: -100_000, valuePaise: 200_000, notDoing: new Set(),
    })!;
    expect(quantities(now.purchases)).toEqual([["B", 10]]);
  });

  it("has a replacement for a sale that couldn't be counted on, once it is made", () => {
    const plan = planOf({
      holdings: [holding("A", 5), holding("X", 10, { waitingSaleReason: "rank 60", lastTradedOn: "2026-11-27" })],
      ranked: ["A", "B"], unusual: { X: null }, closes: { X: null },
    });
    expect(quantities(plan.nextRanked)).toEqual([["B", 10]]);
    const now = purchasesNow(plan, {
      entered: tradesSince(plan, [entry([["sell", "X", 10, 90]])], null),
      held: held(["A", 5]), cashPaise: 90_000, valuePaise: 140_000, notDoing: new Set(),
    })!;
    expect(quantities(now.purchases)).toEqual([["B", 9]]);
  });

  it("gives no place to a sale that wasn't made", () => {
    const plan = planOf({ holdings: [holding("X", 10), holding("Y", 10)], ranked: ["A", "B"], cashPaise: 0 });
    const now = purchasesNow(plan, {
      entered: tradesSince(plan, [entry([["sell", "X", 10]])], null),
      held: held(["Y", 10]), cashPaise: 100_000, valuePaise: 200_000, notDoing: new Set(),
    })!;
    expect(quantities(now.purchases)).toEqual([["A", 10]]);
  });

  it("replaces a purchase that was skipped with the next ranked", () => {
    const plan = salePlan();
    const now = purchasesNow(plan, {
      entered: [], held: held(["A", 5], ["X", 10]), cashPaise: 0, valuePaise: 150_000, notDoing: new Set(["buy:id_B"]),
    })!;
    expect(now.purchases).toMatchObject([{ symbol: "C", rank: 3, quantity: 10 }]);
  });

  it("has nothing to work out again until something has happened", () => {
    const plan = salePlan();
    expect(
      purchasesNow(plan, { entered: [], held: held(["A", 5], ["X", 10]), cashPaise: 0, valuePaise: 150_000, notDoing: new Set() }),
    ).toBeNull();
  });

  it("keeps a sale waiting until it is made or dismissed", () => {
    const plan = salePlan();
    const waiting = (sold: number, notDoing = new Set<string>()) => {
      const entered = sold === 0 ? [] : tradesSince(plan, [entry([["sell", "X", sold]])], null);
      return salesStillWaiting(plan, { entered, held: sold === 10 ? [] : held(["X", 10 - sold]), notDoing }).map((s) => s.symbol);
    };
    expect(waiting(0)).toEqual(["X"]);
    expect(waiting(4)).toEqual(["X"]);
    expect(waiting(10)).toEqual([]);
    expect(waiting(0, new Set(["sell:id_X"]))).toEqual([]);
  });

  it("doesn't wait for a sale when what is held was bought after it", () => {
    const plan = salePlan();
    const entered = tradesSince(plan, [entry([["sell", "X", 10], ["buy", "X", 3]])], null);
    expect(salesStillWaiting(plan, { entered, held: held(["X", 3]), notDoing: new Set() })).toEqual([]);
  });
});

describe("warnings", () => {
  const evening = (date: string) => new Date(`${date}T14:00:00Z`);
  const warningsOn = (now: Date, dataDay: string, more = {}) =>
    planWarnings({ now, dataDay, scope: "rebalance", hasHoldings: true, waitingActionSymbols: [], cashPaise: 0, ...more });

  it("says nothing on the evening of the month's last weekday, or before the next one opens", () => {
    expect(warningsOn(evening("2026-11-30"), "2026-11-30")).toEqual([]);
    expect(warningsOn(new Date("2026-12-01T02:00:00Z"), "2026-11-30")).toEqual([]);
    // 31 Oct 2026 is a Saturday.
    expect(warningsOn(evening("2026-11-01"), "2026-10-30")).toEqual([]);
  });

  it("says when the data may be late or the month isn't over", () => {
    expect(warningsOn(evening("2026-11-30"), "2026-11-27")).toEqual([
      { kind: "dataMayBeLate", expectedDay: "2026-11-30" },
      { kind: "monthNotOver" },
    ]);
  });

  it("allows a first purchase and filling empty places on any day", () => {
    expect(warningsOn(evening("2026-11-12"), "2026-11-12", { hasHoldings: false })).toEqual([]);
    expect(warningsOn(evening("2026-11-12"), "2026-11-12", { scope: "betweenRebalances" })).toEqual([]);
  });

  it("names the Corporate Actions to check, and cash below zero", () => {
    expect(warningsOn(evening("2026-11-30"), "2026-11-30", { waitingActionSymbols: ["A", "A", "B"], cashPaise: -1 })).toEqual([
      { kind: "actionsToCheck", symbols: ["A", "B"] },
      { kind: "cashBelowZero" },
    ]);
  });
});
