import type pg from "pg";

const MA_BAR_COUNTS = [20, 50, 100, 200];
const TRADING_DAYS_PER_YEAR = 252;
/** The least share of a Lookback Window's Trading Days a Security must have traded on. */
const MIN_TRADED_PERCENT = 90;
/** The daily price bands, in percent, that NSE sets. */
const PRICE_BANDS = [2, 5, 10, 20];
/** NSE leaves most closes at this band in Series BE out of its price-band list. */
const OFTEN_UNLISTED_BE_BAND = 2;
/** How far a move may be from a band and still be that band's limit, in percentage points. */
const BAND_TOLERANCE = 0.12;

const movedByOneOf = (bands: number[]) => `EXISTS (
        SELECT 1 FROM unnest(ARRAY[${bands.join(", ")}]) band
        WHERE abs(abs(close / nullif(prev_close, 0) - 1) * 100 - band) <= ${BAND_TOLERANCE}
      )`;

/** Adjusted prices keep the move on one share basis across an ex-date. */
const CIRCUIT_HIT = `(
      (listed_high AND close = high OR listed_low AND close = low)
        AND ${movedByOneOf(PRICE_BANDS)}
      OR series = 'BE' AND listed_high IS NULL
        AND (close = high AND close > prev_close OR close = low AND close < prev_close)
        AND ${movedByOneOf([OFTEN_UNLISTED_BE_BAND])})`;

/**
 * Each Adjusted bar with what the windows aggregate. The Beta returns run between consecutive bars
 * that have a Benchmark close, so both sides of each pair cover the same interval.
 */
const SERIES = `
  CREATE TEMP TABLE factor_bar ON COMMIT DROP AS
  SELECT security_id, symbol, trade_date, series, adjusted_close,
         close, high, turnover, ${CIRCUIT_HIT} AS is_circuit_hit,
         close / nullif(lag(close) OVER by_security, 0) - 1 AS daily_return,
         CASE WHEN bench_close IS NOT NULL
              THEN close / nullif(lag(close) OVER by_benchmarked, 0) - 1 END AS paired_return,
         bench_close / nullif(lag(bench_close) OVER by_benchmarked, 0) - 1 AS bench_return,
         ${MA_BAR_COUNTS.map(
           (n) => `CASE WHEN count(*) OVER last_${n}_bars = ${n} -- numeric, not float8: Postgres re-adds the whole frame on every row for a float average
         THEN avg(adjusted_close) OVER last_${n}_bars END AS ma_${n}`,
         ).join(",\n         ")},
         min(trade_date) OVER (PARTITION BY security_id) AS first_date
  FROM (
    SELECT a.security_id, a.symbol, a.trade_date, a.series, a.close AS adjusted_close,
           a.close::float8 AS close, a.high::float8 AS high,
           (a.turnover_lacs * 100000)::float8 AS turnover, bm.close::float8 AS bench_close,
           a.low::float8 AS low, listed.listed_high, listed.listed_low,
           lag(a.close::float8) OVER (PARTITION BY a.security_id ORDER BY a.trade_date) AS prev_close
    FROM adjusted.daily_bar a
    LEFT JOIN core.benchmark_close bm USING (trade_date)
    LEFT JOIN (
      SELECT trade_date, btrim(symbol) AS symbol, btrim(series) AS series,
             bool_or(btrim(high_low) = 'H') AS listed_high, bool_or(btrim(high_low) = 'L') AS listed_low
      FROM staged.price_band_row
      GROUP BY 1, 2, 3
    ) listed USING (trade_date, symbol, series)
  ) bars
  WINDOW by_security AS (PARTITION BY security_id ORDER BY trade_date),
         by_benchmarked AS (PARTITION BY security_id, bench_close IS NULL ORDER BY trade_date),
         ${MA_BAR_COUNTS.map(
           (n) => `last_${n}_bars AS (PARTITION BY security_id ORDER BY trade_date
                       ROWS BETWEEN ${n - 1} PRECEDING AND CURRENT ROW)`,
         ).join(",\n         ")}`;

/** The Lookback Windows, in months, that get a Sharpe Return. */
const SHORT_WINDOW_MONTHS = [9, 6, 3] as const;
const WINDOW_MONTHS = [12, ...SHORT_WINDOW_MONTHS];
/** The Ranking Windows shorter than a year. */
const SHORT_RANKING_MONTHS = [9, 6] as const;

/** The Lookback Windows ending on each Trading Day that gets Factors, as start date and Trading Day count. */
const WINDOWS = `
  CREATE TEMP TABLE factor_window ON COMMIT DROP AS
  WITH days AS (
    SELECT trade_date, row_number() OVER (ORDER BY trade_date) AS n
    FROM (SELECT DISTINCT trade_date FROM adjusted.daily_bar) d
  )
  SELECT d.trade_date,
         ${WINDOW_MONTHS.map((m) => `s${m}.trade_date AS start_${m}m, d.n - s${m}.n + 1 AS days_${m}m`).join(",\n         ")}
  FROM days d
  ${WINDOW_MONTHS.map(
    (m) => `LEFT JOIN LATERAL (
    SELECT trade_date, n FROM days
    WHERE days.trade_date <= (d.trade_date - interval '${m} months')::date
    ORDER BY trade_date DESC LIMIT 1
  ) s${m} ON true`,
  ).join("\n  ")}
  WHERE d.trade_date >= __FROM__`;

/**
 * Volatility, Beta and Absolute Return of one window, null unless the Security has a bar before the window
 * starts and on enough of its Trading Days.
 */
const shortWindow = (m: number) => `
  LEFT JOIN LATERAL (
    SELECT stddev_samp(f.daily_return) FILTER (WHERE f.trade_date > w.start_${m}m)
             * sqrt(${TRADING_DAYS_PER_YEAR}) * 100 AS volatility,
           regr_slope(f.paired_return, f.bench_return) FILTER (WHERE f.trade_date > w.start_${m}m) AS beta
    FROM factor_bar f
    WHERE f.security_id = b.security_id AND f.trade_date BETWEEN w.start_${m}m AND b.trade_date
    HAVING count(*) * 100 >= w.days_${m}m * ${MIN_TRADED_PERCENT}
  ) v${m} ON b.first_date < w.start_${m}m
  LEFT JOIN LATERAL (
    SELECT (b.close / nullif(f.close, 0) - 1) * 100 AS absolute_return
    FROM factor_bar f
    WHERE f.security_id = b.security_id AND f.trade_date <= w.start_${m}m
      AND v${m}.volatility IS NOT NULL
    ORDER BY f.trade_date DESC LIMIT 1
  ) r${m} ON true`;

const sharpe = (m: number) => `r${m}.absolute_return / nullif(v${m}.volatility, 0)`;

/** `year` has no row, so every 1y Factor is null, unless the Security has enough history. */
const FACTORS = `
  INSERT INTO adjusted.screen_factor
    (security_id, symbol, trade_date, series, close, in_universe, absolute_return_1y, volatility_1y,
     positive_days_1y, sharpe_return_1y, sharpe_return_9m, sharpe_return_6m, sharpe_return_3m, averaged_sharpe_return,
     beta_1y, circuit_hits_1y, ma_20, ma_50, ma_100, ma_200, high_52w, median_turnover_1y,
     ${SHORT_RANKING_MONTHS.map((m) => `volatility_${m}m, beta_${m}m`).join(", ")})
  SELECT b.security_id, b.symbol, b.trade_date, b.series, b.adjusted_close,
         EXISTS (SELECT 1 FROM core.security_name n WHERE n.security_id = b.security_id),
         r.absolute_return, year.volatility, year.positive_days, r.absolute_return / nullif(year.volatility, 0),
         ${SHORT_WINDOW_MONTHS.map(sharpe).join(",\n         ")},
         (r.absolute_return / nullif(year.volatility, 0) + ${SHORT_WINDOW_MONTHS.map(sharpe).join(" + ")}) / 4,
         year.beta, year.circuit_hits, b.ma_20, b.ma_50, b.ma_100, b.ma_200, year.high, year.median_turnover,
         ${SHORT_RANKING_MONTHS.map((m) => `v${m}.volatility, v${m}.beta`).join(", ")}
  FROM factor_bar b
  JOIN factor_window w USING (trade_date)
  LEFT JOIN LATERAL (
    SELECT stddev_samp(f.daily_return) FILTER (WHERE f.trade_date > w.start_12m)
             * sqrt(${TRADING_DAYS_PER_YEAR}) * 100 AS volatility,
           avg((f.daily_return > 0)::int) FILTER (WHERE f.trade_date > w.start_12m) * 100 AS positive_days,
           regr_slope(f.paired_return, f.bench_return) FILTER (WHERE f.trade_date > w.start_12m) AS beta,
           count(*) FILTER (WHERE f.trade_date > w.start_12m AND f.is_circuit_hit) AS circuit_hits,
           max(f.high) AS high,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY f.turnover) AS median_turnover
    FROM factor_bar f
    WHERE f.security_id = b.security_id AND f.trade_date BETWEEN w.start_12m AND b.trade_date
    HAVING count(*) * 100 >= w.days_12m * ${MIN_TRADED_PERCENT}
  ) year ON b.first_date < w.start_12m
  LEFT JOIN LATERAL (
    SELECT (b.close / nullif(f.close, 0) - 1) * 100 AS absolute_return
    FROM factor_bar f
    WHERE f.security_id = b.security_id AND f.trade_date <= w.start_12m
      AND year.high IS NOT NULL
    ORDER BY f.trade_date DESC LIMIT 1
  ) r ON true
  ${SHORT_WINDOW_MONTHS.map(shortWindow).join("")}`;

/**
 * Rebuilds adjusted.screen_factor for every Trading Day from `factorStartDate`. Reads the Adjusted
 * layer, the Benchmark and the Security names, so it runs after all three are built.
 */
export async function buildScreenFactors(client: pg.PoolClient, factorStartDate: string): Promise<void> {
  await client.query("TRUNCATE adjusted.screen_factor");
  await client.query(SERIES);
  await client.query("CREATE INDEX ON factor_bar (security_id, trade_date)");
  await client.query("ANALYZE factor_bar");
  // CREATE TABLE AS takes no parameters.
  await client.query(WINDOWS.replace("__FROM__", client.escapeLiteral(factorStartDate)));
  await client.query("ANALYZE factor_window");
  await client.query(FACTORS);
}
