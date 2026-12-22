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

/** Up 1% × `scale` then down 1% × `scale`, on alternate days. */
const zigzag = (scale: number) => {
  let close = 100;
  return DAYS.map((_, i) => (i === 0 ? close : (close *= 1 + (i % 2 ? 0.01 : -0.01) * scale)));
};
const BENCHMARK = zigzag(1);

interface Bar {
  close: number;
  high?: number;
  turnoverLacs?: number;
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
  PATCHY: (_, i) => (i % 8 === 7 ? undefined : { close: 100 + (i % 2) }),
  GAPPY: (_, i) => (i % 20 === 19 ? undefined : { close: 100 + (i % 2) }),
  FUNDETF: () => ({ close: 50 }),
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
  await write("corporate-actions/2026-10-09.json", JSON.stringify([{ symbol: "SPLIT", subject: "Split", exDate: "02-Mar-2026" }]));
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
     SELECT 'bars.csv', n, symbol, 'EQ', to_char(day, 'DD-Mon-YYYY'), close, close, high, close,
            close, close, close, 1000, turnover, 10
     FROM unnest($1::text[], $2::date[], $3::text[], $4::text[], $5::text[])
       WITH ORDINALITY AS r(symbol, day, close, high, turnover, n)`,
    [
      bars.map((b) => b.symbol),
      bars.map((b) => b.day),
      bars.map((b) => String(b.close)),
      bars.map((b) => String(b.high ?? b.close)),
      bars.map((b) => String(b.turnoverLacs ?? 200)),
    ],
  );
  await t.db.query(
    `INSERT INTO staged.index_row (source_file, line_number, trade_date, security, close_price)
     SELECT 'index.csv', n, day, 'Nifty 50', close
     FROM unnest($1::date[], $2::text[]) WITH ORDINALITY AS r(day, close, n)`,
    [DAYS.filter((d) => d !== NO_BENCHMARK_DAY), DAYS.flatMap((d, i) => (d === NO_BENCHMARK_DAY ? [] : [String(BENCHMARK[i])]))],
  );
  await build(t.db, { startDate: START_DATE, referenceDir });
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
  sharpe_return_1y: number | null;
  beta_1y: number | null;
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

describe("build: Factors", () => {
  it("has a row for every Trading Day from 1 Oct 2026 to the latest, and none before", async () => {
    expect(await firstAndLast()).toEqual({ first: "2026-10-01", last: "2026-10-09", days: 7 });
  });

  it("computes Absolute Return, Volatility and Sharpe Return over the year's window", async () => {
    expect(RETURNS % 2).toBe(0);
    const f = await factors("TWICE");

    expect(f.absolute_return_1y).toBeCloseTo(twiceReturn(), 8);
    expect(f.volatility_1y).toBeCloseTo(twiceVolatility(), 8);
    expect(f.sharpe_return_1y).toBeCloseTo(twiceReturn() / twiceVolatility(), 8);
  });

  it("shows no jump in the Factors for a split inside the window", async () => {
    const [split, unsplit] = [await factors("SPLIT"), await factors("TWICE")];

    for (const key of ["absolute_return_1y", "volatility_1y", "beta_1y", "ma_200", "high_52w"] as const) {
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

  it("gives a recent listing no 1y Factors and no MA 200", async () => {
    expect(await factors("RECENT")).toMatchObject({
      absolute_return_1y: null,
      volatility_1y: null,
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
