import type pg from "pg";

const MA_BARS = 200;
const TRADING_DAYS_PER_YEAR = 252;
/** The least share of a Lookback Window's Trading Days a Security must have traded on. */
const MIN_TRADED_PERCENT = 90;

/**
 * Each Adjusted bar with what the windows aggregate. The Beta returns run between consecutive bars
 * that have a Benchmark close, so both sides of each pair cover the same interval.
 */
const SERIES = `
  CREATE TEMP TABLE factor_bar ON COMMIT DROP AS
  SELECT security_id, symbol, trade_date, series, adjusted_close,
         close, high, turnover,
         close / nullif(lag(close) OVER by_security, 0) - 1 AS daily_return,
         CASE WHEN bench_close IS NOT NULL
              THEN close / nullif(lag(close) OVER by_benchmarked, 0) - 1 END AS paired_return,
         bench_close / nullif(lag(bench_close) OVER by_benchmarked, 0) - 1 AS bench_return,
         CASE WHEN count(*) OVER last_bars = ${MA_BARS} -- numeric, not float8: Postgres re-adds the whole frame on every row for a float average
         THEN avg(adjusted_close) OVER last_bars END AS ma_200,
         min(trade_date) OVER (PARTITION BY security_id) AS first_date
  FROM (
    SELECT a.security_id, a.symbol, a.trade_date, a.series, a.close AS adjusted_close,
           a.close::float8 AS close, a.high::float8 AS high,
           (a.turnover_lacs * 100000)::float8 AS turnover, bm.close::float8 AS bench_close
    FROM adjusted.daily_bar a
    LEFT JOIN core.benchmark_close bm USING (trade_date)
  ) bars
  WINDOW by_security AS (PARTITION BY security_id ORDER BY trade_date),
         by_benchmarked AS (PARTITION BY security_id, bench_close IS NULL ORDER BY trade_date),
         last_bars AS (PARTITION BY security_id ORDER BY trade_date
                       ROWS BETWEEN ${MA_BARS - 1} PRECEDING AND CURRENT ROW)`;

/** The 1 year Lookback Window ending on each Trading Day that gets Factors. */
const WINDOWS = `
  CREATE TEMP TABLE factor_window ON COMMIT DROP AS
  WITH days AS (
    SELECT trade_date, row_number() OVER (ORDER BY trade_date) AS n
    FROM (SELECT DISTINCT trade_date FROM adjusted.daily_bar) d
  )
  SELECT d.trade_date, s.trade_date AS window_start, d.n - s.n + 1 AS window_days
  FROM days d
  LEFT JOIN LATERAL (
    SELECT trade_date, n FROM days
    WHERE days.trade_date <= (d.trade_date - interval '1 year')::date
    ORDER BY trade_date DESC LIMIT 1
  ) s ON true
  WHERE d.trade_date >= __FROM__`;

/** `year` has no row, so every 1y Factor is null, unless the Security has enough history. */
const FACTORS = `
  INSERT INTO adjusted.screen_factor
    (security_id, symbol, trade_date, series, close, in_universe, absolute_return_1y, volatility_1y,
     sharpe_return_1y, beta_1y, ma_200, high_52w, median_turnover_1y)
  SELECT b.security_id, b.symbol, b.trade_date, b.series, b.adjusted_close,
         EXISTS (SELECT 1 FROM core.security_name n WHERE n.security_id = b.security_id),
         r.absolute_return, year.volatility, r.absolute_return / nullif(year.volatility, 0),
         year.beta, b.ma_200, year.high, year.median_turnover
  FROM factor_bar b
  JOIN factor_window w USING (trade_date)
  LEFT JOIN LATERAL (
    SELECT stddev_samp(f.daily_return) FILTER (WHERE f.trade_date > w.window_start)
             * sqrt(${TRADING_DAYS_PER_YEAR}) * 100 AS volatility,
           regr_slope(f.paired_return, f.bench_return) FILTER (WHERE f.trade_date > w.window_start) AS beta,
           max(f.high) AS high,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY f.turnover) AS median_turnover
    FROM factor_bar f
    WHERE f.security_id = b.security_id AND f.trade_date BETWEEN w.window_start AND b.trade_date
    HAVING count(*) * 100 >= w.window_days * ${MIN_TRADED_PERCENT}
  ) year ON b.first_date < w.window_start
  LEFT JOIN LATERAL (
    SELECT (b.close / nullif(f.close, 0) - 1) * 100 AS absolute_return
    FROM factor_bar f
    WHERE f.security_id = b.security_id AND f.trade_date <= w.window_start
      AND year.high IS NOT NULL
    ORDER BY f.trade_date DESC LIMIT 1
  ) r ON true`;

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
