import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "../src/build";
import { START_DATE } from "../src/config";
import { createTestDb, type TestDb } from "./testDb";

/** Every weekday in the range stands for a Trading Day. */
function weekdays(from: string, to: string): string[] {
  const days: string[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() % 6 !== 0) days.push(d.toISOString().slice(0, 10));
  }
  return days;
}

const DAYS = weekdays("2025-09-01", "2026-10-09").filter((d) => d !== "2026-01-26");
/** The day most assertions look at. A year earlier is a Sunday, so its window starts on the Friday. */
const DAY = "2026-10-05";
const WINDOW_START = "2025-10-03";
const WINDOW = DAYS.slice(DAYS.indexOf(WINDOW_START), DAYS.indexOf(DAY) + 1);
const RETURNS = WINDOW.length - 1;
const SPLIT_DAY = "2026-03-02";
const NO_BENCHMARK_DAY = "2026-05-14";
const LISTED_LATE = "2026-06-05";
const LISTED_EIGHT_MONTHS_BEFORE = "2026-02-05";

/** Up 1% × `scale` then down 1% × `scale`, on alternate days. */
const zigzag = (scale: number) => {
  let close = 100;
  return DAYS.map((_, i) => (i === 0 ? close : (close *= 1 + (i % 2 ? 0.01 : -0.01) * scale)));
};
const BENCHMARK = zigzag(1);

interface Bar {
  close: number;
  high?: number;
  low?: number;
  turnoverLacs?: number;
  series?: "EQ" | "BE";
}

/** A Security's bar for each day, or undefined on days it did not trade. */
const SECURITIES: Record<string, (day: string, i: number) => Bar | undefined> = {
  TWICE: (_, i) => ({ close: zigzag(2)[i]! }),
  SPLIT: (day, i) => ({ close: zigzag(2)[i]! * (day < SPLIT_DAY ? 2 : 1) }),
  MIRROR: (_, i) => ({ close: BENCHMARK[i]! }),
  STEPS: (day) => ({
    close: day < DAYS[DAYS.indexOf(DAY) - 49]! ? 100 : 200,
    high: day === "2025-09-15" ? 900 : day === "2026-01-15" ? 500 : 250,
    turnoverLacs: day < "2025-10-03" ? 9000 : day === "2026-01-15" ? 8000 : 250,
  }),
  RECENT: (day) => (day >= LISTED_LATE ? { close: 100 } : undefined),
  EIGHTMONTHS: (day, i) => (day >= LISTED_EIGHT_MONTHS_BEFORE ? { close: zigzag(2)[i]! } : undefined),
  PATCHY: (_, i) => (i % 8 === 7 ? undefined : { close: 100 + (i % 2) }),
  GAPPY: (_, i) => (i % 20 === 19 ? undefined : { close: 100 + (i % 2) }),
  FUNDETF: () => ({ close: 50 }),
  HITTER: (day) => HITTER_BARS[day] ?? { close: 100 },
  SPLITHIT: (day) => (day < SPLIT_DAY ? { close: 200 } : day === SPLIT_DAY ? { close: 105 } : { close: 100 }),
  TWOSIDES: (day) => TWO_SIDES_BARS[day] ?? { close: 100 },
  BEBAND: (day) => ({ ...(UNLISTED_BARS[day] ?? MID_RANGE), series: "BE" }),
  EQBAND: (day) => UNLISTED_BARS[day] ?? MID_RANGE,
  CLIMB: (day) => (day === CLIMB_MISSED_DAY ? undefined : { close: climbClose(day) }),
};

const CLIMB_MISSED_DAY = "2026-06-10";

/**
 * Unchanged except: up on the window's first day, up on 2026-02-10, up across a split (unadjusted it
 * halves), down on 04-10 and up on the day after the one it did not trade.
 */
function climbClose(day: string): number {
  if (day < WINDOW_START) return 200;
  if (day < "2026-02-10") return 202;
  if (day < SPLIT_DAY) return 206;
  if (day < "2026-04-10") return 104;
  return day < CLIMB_MISSED_DAY ? 102 : 105;
}

/** NSE's price-band list: `H` or `L` for a Security on a day, as it lists them. */
const LISTED: Record<string, { symbol: string; highLow: "H" | "L"; series?: "BE" }[]> = {
  "2025-09-15": [{ symbol: "HITTER", highLow: "H" }],
  "2026-02-10": [{ symbol: "HITTER", highLow: "H" }],
  "2026-03-10": [{ symbol: "HITTER", highLow: "L" }],
  "2026-04-10": [{ symbol: "HITTER", highLow: "H" }],
  "2026-05-11": [{ symbol: "HITTER", highLow: "L" }],
  "2026-06-10": [{ symbol: "HITTER", highLow: "H" }],
  [SPLIT_DAY]: [{ symbol: "SPLITHIT", highLow: "H" }],
  "2026-07-14": [{ symbol: "TWOSIDES", highLow: "H" }, { symbol: "TWOSIDES", highLow: "L" }],
  "2026-07-21": [{ symbol: "TWOSIDES", highLow: "L" }, { symbol: "TWOSIDES", highLow: "H" }],
  "2026-07-28": [{ symbol: "TWOSIDES", highLow: "H" }, { symbol: "TWOSIDES", highLow: "L" }],
};

/** Closed at its low, then at its high, then locked at one price: one Circuit Hit each. */
const TWO_SIDES_BARS: Record<string, Bar> = {
  "2026-07-14": { close: 95, high: 101 },
  "2026-07-21": { close: 105, low: 99 },
  "2026-07-28": { close: 105 },
};

/** At neither extreme, so the return to 100 after each move below is no Circuit Hit. */
const MID_RANGE: Bar = { close: 100, high: 101, low: 99 };

/**
 * Days NSE lists nothing. Only the first two count, and only in BE: up 2% at the high and down 2% at
 * the low. Then a rise closing at the low, a fall closing at the high, a close short of the high, a
 * 2.2% move and a 5% one.
 */
const UNLISTED_BARS: Record<string, Bar> = {
  "2026-02-11": { close: 102, low: 100 },
  "2026-03-11": { close: 98, high: 100 },
  "2026-04-13": { close: 102, high: 104 },
  "2026-05-12": { close: 98, low: 96 },
  "2026-06-11": { close: 102, high: 103, low: 100 },
  "2026-07-13": { close: 102.2, low: 100 },
  "2026-08-11": { close: 105, low: 100 },
};

/**
 * Bars of HITTER away from 100. Two Circuit Hits in the window: up 10% on 2026-02-10 and down 5% on
 * 03-10. The rest don't count: a touch (04-10), a listed L that closed at its high (05-11), a move
 * of 6.3% (06-10), and an upper hit before the window (2025-09-15).
 */
const HITTER_BARS: Record<string, Bar> = {
  "2025-09-15": { close: 110 },
  "2026-02-10": { close: 110 },
  "2026-03-10": { close: 95 },
  "2026-04-10": { close: 105, high: 107 },
  "2026-05-11": { close: 106.3, low: 100 },
  "2026-06-10": { close: 106.3 },
};

let t: TestDb;
let referenceDir: string;

beforeAll(async () => {
  t = await createTestDb();
  referenceDir = await fs.mkdtemp(path.join(os.tmpdir(), "factors-test-"));
  const write = async (file: string, text: string) => {
    await fs.mkdir(path.dirname(path.join(referenceDir, file)), { recursive: true });
    await fs.writeFile(path.join(referenceDir, file), text);
  };
  const companies = Object.keys(SECURITIES).filter((s) => s !== "FUNDETF");
  await write("equity-list/2026-10-09.csv", ["SYMBOL,NAME OF COMPANY", ...companies.map((s) => `${s},${s} Limited`)].join("\n"));
  await write("corporate-actions/2026-10-09.json", JSON.stringify([
    { symbol: "SPLIT", subject: "Split", exDate: "02-Mar-2026" },
    { symbol: "SPLITHIT", subject: "Split", exDate: "02-Mar-2026" },
    { symbol: "CLIMB", subject: "Split", exDate: "02-Mar-2026" },
  ]));
  await write("action-interpretations.csv", "description,type,ratio,old_face_value,new_face_value,issue_price\nSplit,split,,10,5,\n");

  const bars = DAYS.flatMap((day, i) =>
    Object.entries(SECURITIES).flatMap(([symbol, barOn]) => {
      const bar = barOn(day, i);
      return bar ? [{ symbol, day, ...bar }] : [];
    }),
  );
  await t.db.query(
    `INSERT INTO staged.bhavcopy_row
       (source_file, line_number, symbol, series, date1, prev_close, open_price, high_price, low_price,
        last_price, close_price, avg_price, ttl_trd_qnty, turnover_lacs, no_of_trades)
     SELECT 'bars.csv', n, symbol, series, to_char(day, 'DD-Mon-YYYY'), close, close, high, low,
            close, close, close, 1000, turnover, 10
     FROM unnest($1::text[], $2::date[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[])
       WITH ORDINALITY AS r(symbol, day, close, high, turnover, low, series, n)`,
    [
      bars.map((b) => b.symbol),
      bars.map((b) => b.day),
      bars.map((b) => String(b.close)),
      bars.map((b) => String(b.high ?? b.close)),
      bars.map((b) => String(b.turnoverLacs ?? 200)),
      bars.map((b) => String(b.low ?? b.close)),
      bars.map((b) => b.series ?? "EQ"),
    ],
  );
  const listings = Object.entries(LISTED).flatMap(([day, rows]) => rows.map((r) => ({ day, ...r })));
  await t.db.query(
    `INSERT INTO staged.price_band_row (source_file, line_number, trade_date, symbol, series, high_low)
     SELECT 'bands.csv', n, day, symbol, series, high_low
     FROM unnest($1::date[], $2::text[], $3::text[], $4::text[]) WITH ORDINALITY AS r(day, symbol, high_low, series, n)`,
    [listings.map((l) => l.day), listings.map((l) => l.symbol), listings.map((l) => l.highLow), listings.map((l) => l.series ?? "EQ")],
  );
  await t.db.query(
    `INSERT INTO staged.index_row (source_file, line_number, trade_date, security, close_price)
     SELECT 'index.csv', n, day, 'Nifty 50', close
     FROM unnest($1::date[], $2::text[]) WITH ORDINALITY AS r(day, close, n)`,
    [DAYS.filter((d) => d !== NO_BENCHMARK_DAY), DAYS.flatMap((d, i) => (d === NO_BENCHMARK_DAY ? [] : [String(BENCHMARK[i])]))],
  );
  await build(t.db, { startDate: START_DATE, referenceDir, factorStartDate: "2025-10-01" });
});
afterAll(async () => {
  await t.drop();
  await fs.rm(referenceDir, { recursive: true, force: true });
});

interface Factors {
  series: string;
  close: string;
  in_universe: boolean;
  absolute_return_1y: number | null;
  volatility_1y: number | null;
  volatility_9m: number | null;
  volatility_6m: number | null;
  positive_days_1y: number | null;
  sharpe_return_1y: number | null;
  sharpe_return_9m: number | null;
  sharpe_return_6m: number | null;
  sharpe_return_3m: number | null;
  averaged_sharpe_return: number | null;
  beta_1y: number | null;
  beta_9m: number | null;
  beta_6m: number | null;
  circuit_hits_1y: number | null;
  ma_20: number | null;
  ma_50: number | null;
  ma_100: number | null;
  ma_200: number | null;
  high_52w: number | null;
  median_turnover_1y: number | null;
}

const factors = async (symbol: string, day = DAY): Promise<Factors> =>
  (await t.db.query<Factors>("SELECT * FROM adjusted.screen_factor WHERE symbol = $1 AND trade_date = $2", [symbol, day])).rows[0]!;

const firstAndLast = async () =>
  (
    await t.db.query<{ first: string; last: string; days: number }>(
      `SELECT min(trade_date)::text AS first, max(trade_date)::text AS last, count(DISTINCT trade_date)::int AS days
       FROM adjusted.screen_factor`,
    )
  ).rows[0]!;

/** TWICE zigzags ±2% over an even number of returns, so its mean return is 0 and every deviation is 2%. */
const twiceReturn = () => ((1 - 0.02 ** 2) ** (RETURNS / 2) - 1) * 100;
const twiceVolatility = () => 2 * Math.sqrt(RETURNS / (RETURNS - 1)) * Math.sqrt(252);

/** With the sample standard deviation of the closes' daily returns. */
function volatilityOf(closes: number[]): number {
  const returns = closes.slice(1).map((c, i) => c / closes[i]! - 1);
  const mean = returns.reduce((a, r) => a + r, 0) / returns.length;
  const variance = returns.reduce((a, r) => a + (r - mean) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(variance) * Math.sqrt(252) * 100;
}
const sharpeOf = (closes: number[]) => ((closes.at(-1)! / closes[0]! - 1) * 100) / volatilityOf(closes);
const twiceClosesFrom = (windowStart: string) => zigzag(2).slice(DAYS.indexOf(windowStart), DAYS.indexOf(DAY) + 1);
const twiceSharpeFrom = (windowStart: string) => sharpeOf(twiceClosesFrom(windowStart));

/** Slope of TWICE's returns on the Benchmark's, between the window's days that have a Benchmark close. */
function twiceBetaFrom(windowStart: string): number {
  const paired = DAYS.map((_, i) => i).filter(
    (i) => i >= DAYS.indexOf(windowStart) && i <= DAYS.indexOf(DAY) && DAYS[i] !== NO_BENCHMARK_DAY,
  );
  const returnsOf = (closes: number[]) => paired.slice(1).map((day, i) => closes[day]! / closes[paired[i]!]! - 1);
  const [ys, xs] = [returnsOf(zigzag(2)), returnsOf(BENCHMARK)];
  const mean = (values: number[]) => values.reduce((a, v) => a + v, 0) / values.length;
  const [meanY, meanX] = [mean(ys), mean(xs)];
  return (
    xs.reduce((a, x, i) => a + (x - meanX) * (ys[i]! - meanY), 0) / xs.reduce((a, x) => a + (x - meanX) ** 2, 0)
  );
}
/** A year before DAY is 2025-10-05; 9, 6 and 3 months before are 2026-01-05, 04-05 and 07-05 (Sundays, so the Friday). */
const NINE_MONTH_START = "2026-01-05";
const SIX_MONTH_START = "2026-04-03";
const THREE_MONTH_START = "2026-07-03";

describe("build: Factors", () => {
  it("has a row for every Trading Day from the Factor start date to the latest, and none before", async () => {
    const days = DAYS.filter((d) => d >= "2025-10-01").length;

    expect(await firstAndLast()).toEqual({ first: "2025-10-01", last: "2026-10-09", days });
  });

  it("computes Absolute Return, Volatility and Sharpe Return over the year's window", async () => {
    expect(RETURNS % 2).toBe(0);
    const f = await factors("TWICE");

    expect(f.absolute_return_1y).toBeCloseTo(twiceReturn(), 8);
    expect(f.volatility_1y).toBeCloseTo(twiceVolatility(), 8);
    expect(f.sharpe_return_1y).toBeCloseTo(twiceReturn() / twiceVolatility(), 8);
  });

  it("computes Sharpe Return over 9, 6 and 3 month windows, and averages the four", async () => {
    const f = await factors("TWICE");
    const [nine, six, three] = [NINE_MONTH_START, SIX_MONTH_START, THREE_MONTH_START].map(twiceSharpeFrom);

    expect(f.sharpe_return_9m).toBeCloseTo(nine!, 8);
    expect(f.sharpe_return_6m).toBeCloseTo(six!, 8);
    expect(f.sharpe_return_3m).toBeCloseTo(three!, 8);
    expect(f.averaged_sharpe_return).toBeCloseTo((twiceReturn() / twiceVolatility() + nine! + six! + three!) / 4, 8);
  });

  it("computes Volatility and Beta over 9 and 6 month windows, skipping a day with no Benchmark close", async () => {
    expect(NO_BENCHMARK_DAY > SIX_MONTH_START).toBe(true);
    const f = await factors("TWICE");

    expect(f.volatility_9m).toBeCloseTo(volatilityOf(twiceClosesFrom(NINE_MONTH_START)), 8);
    expect(f.volatility_6m).toBeCloseTo(volatilityOf(twiceClosesFrom(SIX_MONTH_START)), 8);
    expect(f.beta_9m).toBeCloseTo(twiceBetaFrom(NINE_MONTH_START), 8);
    expect(f.beta_6m).toBeCloseTo(twiceBetaFrom(SIX_MONTH_START), 8);
    expect((await factors("MIRROR")).beta_6m).toBeCloseTo(1, 8);
  });

  it("gives a Security with 8 months of history only the 6 month Volatility and Beta", async () => {
    const f = await factors("EIGHTMONTHS");

    expect(f.volatility_6m).toBeCloseTo(volatilityOf(twiceClosesFrom(SIX_MONTH_START)), 8);
    expect(f.beta_6m).toBeCloseTo(twiceBetaFrom(SIX_MONTH_START), 8);
    expect(f).toMatchObject({ volatility_9m: null, beta_9m: null, volatility_1y: null, beta_1y: null });
  });

  it("has no Averaged Sharpe Return when any of the four windows lacks enough history", async () => {
    // listed after the 6 month window started
    const f = await factors("RECENT");

    expect(f.sharpe_return_6m).toBeNull();
    expect(f.averaged_sharpe_return).toBeNull();
  });

  it("computes Positive Days over the window's returns on the days it traded", async () => {
    const f = await factors("CLIMB");

    expect(f.positive_days_1y).toBeCloseTo((3 / (RETURNS - 1)) * 100, 8);
  });

  it("shows no jump in the Factors for a split inside the window", async () => {
    const [split, unsplit] = [await factors("SPLIT"), await factors("TWICE")];

    for (const key of ["absolute_return_1y", "volatility_1y", "positive_days_1y", "beta_1y", "ma_200", "high_52w"] as const) {
      expect(split[key], key).toBeCloseTo(unsplit[key]!, 8);
    }
  });

  it("measures Beta against the Benchmark, skipping days it has no close", async () => {
    expect((await factors("MIRROR")).beta_1y).toBeCloseTo(1, 8);
    expect((await factors("TWICE")).beta_1y).toBeCloseTo(2, 2);
  });

  it("averages the last 200 closes, takes the highest high in the window and the median daily rupee turnover", async () => {
    const f = await factors("STEPS");

    expect(Number(f.close)).toBe(200);
    expect(f.ma_200).toBeCloseTo((150 * 100 + 50 * 200) / 200, 8);
    expect(f.high_52w).toBe(500); // the 900 is before the window
    expect(f.median_turnover_1y).toBe(25_000_000); // 250 lakhs
  });

  it("averages the last 20, 50 and 100 closes, and has none for a Security with fewer bars", async () => {
    const steps = await factors("STEPS"); // 200 for the last 50 bars, 100 before
    const recent = await factors("RECENT"); // listed in June: over 50 bars, under 100

    expect(steps.ma_20).toBe(200);
    expect(steps.ma_50).toBe(200);
    expect(steps.ma_100).toBe(150);
    expect(recent.ma_50).toBe(100);
    expect(recent.ma_100).toBeNull();
  });

  it("counts Circuit Hits in the window: closed at the listed extreme, on a 2, 5, 10 or 20% move", async () => {
    const f = await factors("HITTER");

    expect(f.circuit_hits_1y).toBe(2);
  });

  it("measures a Circuit Hit's move on one share basis across an ex-date", async () => {
    expect((await factors("SPLITHIT")).circuit_hits_1y).toBe(1); // +5% adjusted, -47.5% unadjusted
    expect((await factors("TWICE")).circuit_hits_1y).toBe(0);
  });

  it("counts one Circuit Hit for a day listed both H and L that closed at either extreme", async () => {
    expect((await factors("TWOSIDES")).circuit_hits_1y).toBe(3);
  });

  it("counts an unlisted 2% close at the day's extreme in BE, with the move's direction, and no other band", async () => {
    expect((await factors("BEBAND")).circuit_hits_1y).toBe(2);
  });

  it("counts no unlisted close in EQ", async () => {
    expect((await factors("EQBAND")).circuit_hits_1y).toBe(0);
  });

  it("has no Circuit Hits count without enough history", async () => {
    expect((await factors("RECENT")).circuit_hits_1y).toBeNull();
  });

  it("gives a recent listing no 1y Factors and no MA 200", async () => {
    expect(await factors("RECENT")).toMatchObject({
      absolute_return_1y: null,
      volatility_1y: null,
      positive_days_1y: null,
      sharpe_return_1y: null,
      beta_1y: null,
      ma_200: null,
      high_52w: null,
      median_turnover_1y: null,
      series: "EQ",
    });
  });

  it("needs a Daily Bar on at least 90% of the window's Trading Days", async () => {
    const patchy = await factors("PATCHY"); // misses 1 in 8
    const gappy = await factors("GAPPY"); // misses 1 in 20

    expect(patchy.absolute_return_1y).toBeNull();
    expect(patchy.ma_200).not.toBeNull();
    expect(gappy.absolute_return_1y).not.toBeNull();
  });

  it("has no row for a Security on a Trading Day it did not trade", async () => {
    const missed = DAYS.filter((d, i) => i % 8 === 7 && d >= "2026-10-01")[0]!;

    expect(await factors("PATCHY", missed)).toBeUndefined();
  });

  it("puts companies in the equity list in the Universe, and not an ETF", async () => {
    expect((await factors("TWICE")).in_universe).toBe(true);
    expect((await factors("FUNDETF")).in_universe).toBe(false);
  });

  it("starts where the configured date says, with the same values", async () => {
    const before = await factors("TWICE");

    await build(t.db, { startDate: START_DATE, referenceDir, factorStartDate: "2026-10-05" });

    expect(await firstAndLast()).toEqual({ first: "2026-10-05", last: "2026-10-09", days: 5 });
    expect(await factors("TWICE")).toEqual(before);
  });
});
