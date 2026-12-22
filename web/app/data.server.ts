import pg from "pg";
import { RANGE_MONTHS, type Range } from "./ranges";
import type { RankingFactor, Screen } from "./screens";

/**
 * Every query the web app makes lives in this module (ADR 0004). It reads the pipeline's
 * tables and never writes: connections are opened with default_transaction_read_only=on.
 */
export type Db = pg.Pool;

/** A pool whose every transaction is read-only, so an accidental write fails. */
export function openDb(url = process.env.DATABASE_URL): Db {
  if (!url) {
    throw new Error("DATABASE_URL is not set, e.g. postgres://localhost/nse_pipeline");
  }
  return new pg.Pool({
    connectionString: url,
    options: "-c default_transaction_read_only=on",
  });
}

let shared: Db | undefined;

/** The app's one pool, opened on first use. */
export function getDb(): Db {
  return (shared ??= openDb());
}

export const TOP_COUNT = 30;

export interface RankedSecurity {
  rank: number;
  symbol: string;
  /** Company name; the symbol where none is known. */
  name: string;
  /** Market Cap in ₹ crore. */
  marketCapCr: number;
  /** Unadjusted close on the latest Trading Day. */
  close: number;
  /** Adjusted close vs previous close, in percent; null when there is no previous close. */
  changePct: number | null;
}

export interface TopSecurities {
  /** The latest Trading Day with a Daily Bar (YYYY-MM-DD); null when there are none. */
  tradeDate: string | null;
  securities: RankedSecurity[];
}

/**
 * The Securities with the highest Market Cap on the latest Trading Day. Only Securities with a
 * Daily Bar that day are ranked; each uses its most recent Issue Size on or before that day.
 */
export async function topSecurities(db: Db): Promise<TopSecurities> {
  const { rows } = await db.query<{
    trade_date: string;
    symbol: string;
    name: string;
    market_cap_cr: number;
    close: number;
    change_pct: number | null;
  }>(
    `WITH latest AS (SELECT max(trade_date) AS trade_date FROM core.daily_bar)
     SELECT b.trade_date::text AS trade_date,
            b.symbol,
            COALESCE(n.name, b.symbol) AS name,
            (i.issue_size * b.close / 10000000)::float8 AS market_cap_cr,
            b.close::float8 AS close,
            ((a.close / NULLIF(a.prev_close, 0) - 1) * 100)::float8 AS change_pct
     FROM latest
     JOIN core.daily_bar b ON b.trade_date = latest.trade_date
     JOIN adjusted.daily_bar a ON a.security_id = b.security_id AND a.trade_date = b.trade_date
     JOIN LATERAL (
       SELECT issue_size FROM core.issue_size
       WHERE security_id = b.security_id AND trade_date <= b.trade_date
       ORDER BY trade_date DESC LIMIT 1
     ) i ON true
     LEFT JOIN core.security_name n ON n.security_id = b.security_id
     ORDER BY market_cap_cr DESC, b.symbol
     LIMIT $1`,
    [TOP_COUNT],
  );

  return {
    tradeDate: rows[0]?.trade_date ?? null,
    securities: rows.map((r, i) => ({
      rank: i + 1,
      symbol: r.symbol,
      name: r.name,
      marketCapCr: r.market_cap_cr,
      close: r.close,
      changePct: r.change_pct,
    })),
  };
}

export interface PriceBar {
  /** Trading Day, YYYY-MM-DD. */
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Adjusted traded quantity (shares), on today's share basis. */
  volume: number;
}

export interface CompanyPrices {
  /** The Security's current symbol. */
  symbol: string;
  /** Company name; the symbol where none is known. */
  name: string;
  /** Adjusted bars, oldest first. */
  bars: PriceBar[];
}

/**
 * One Security's Adjusted Price history. `symbol` is its current symbol; it is resolved to the
 * Security ID, so bars from before a rename are included. Null when no Security trades under it.
 */
export async function companyPrices(db: Db, symbol: string, range: Range): Promise<CompanyPrices | null> {
  const { rows: found } = await db.query<{ security_id: string; name: string }>(
    `SELECT s.security_id, COALESCE(n.name, s.symbol) AS name
     FROM core.security_symbol s
     LEFT JOIN core.security_name n ON n.security_id = s.security_id
     WHERE s.symbol = $1 AND s.to_date = 'infinity'`,
    [symbol],
  );
  const securityId = found[0]?.security_id;
  if (securityId === undefined) return null;

  const { rows } = await db.query<PriceBar>(
    `SELECT trade_date::text AS date, open::float8 AS open, high::float8 AS high,
            low::float8 AS low, close::float8 AS close, traded_qty::float8 AS volume
     FROM adjusted.daily_bar
     WHERE security_id = $1
       AND trade_date >= (SELECT max(trade_date) FROM adjusted.daily_bar) - make_interval(months => $2)
     ORDER BY trade_date`,
    [securityId, RANGE_MONTHS[range]],
  );
  return { symbol, name: found[0]!.name, bars: rows };
}

export interface ScreenedSecurity {
  rank: number;
  /** The Security's current symbol, even on a past Trading Day. */
  symbol: string;
  /** Company name; the symbol where none is known. */
  name: string;
  series: string;
  /** Market Cap in ₹ crore; null when no Issue Size is known by that day. */
  marketCapCr: number | null;
  absoluteReturn: number;
  /** Null when the Volatility is zero. */
  sharpeReturn: number | null;
  beta: number | null;
  volatility: number;
  ma200: number | null;
  /** Adjusted close. */
  close: number;
  averagedSharpeReturn: number | null;
  /** Circuit Hits over 1y. */
  circuitHits: number | null;
}

export interface ScreenResult {
  /** Every Trading Day that has Factors, newest first. */
  tradingDays: string[];
  /** The Trading Day of this result; null when no Factors are built yet. */
  tradeDate: string | null;
  /** Every passing Security, in rank order. */
  securities: ScreenedSecurity[];
}

const RANKING_COLUMNS: Record<RankingFactor, string> = {
  sharpeReturn: "sharpe_return_1y",
  averagedSharpeReturn: "averaged_sharpe_return",
  volatility: "volatility_1y",
  beta: "beta_1y",
};

/**
 * A Screen Result for one Trading Day, by default the latest. Null when `date` is given but has
 * no Factors.
 */
export async function screenResult(db: Db, screen: Screen, date?: string): Promise<ScreenResult | null> {
  const { rows: days } = await db.query<{ trade_date: string }>(
    "SELECT DISTINCT trade_date::text AS trade_date FROM adjusted.screen_factor ORDER BY trade_date DESC",
  );
  const tradingDays = days.map((d) => d.trade_date);
  // Matching against the list also keeps a malformed date out of the query.
  if (date !== undefined && !tradingDays.includes(date)) return null;
  const tradeDate = date ?? tradingDays[0];
  if (tradeDate === undefined) return { tradingDays, tradeDate: null, securities: [] };

  const rankBy = `f.${RANKING_COLUMNS[screen.rankBy]}`;
  const order = screen.direction === "highestFirst" ? "DESC" : "ASC";
  const { rows } = await db.query<Omit<ScreenedSecurity, "rank">>(
    `SELECT COALESCE(s.symbol, f.symbol) AS symbol,
            COALESCE(n.name, s.symbol, f.symbol) AS name,
            f.series,
            (i.issue_size * b.close / 10000000)::float8 AS "marketCapCr",
            f.absolute_return_1y AS "absoluteReturn",
            f.sharpe_return_1y AS "sharpeReturn",
            f.beta_1y AS beta,
            f.volatility_1y AS volatility,
            f.ma_200 AS ma200,
            f.close::float8 AS close,
            f.averaged_sharpe_return AS "averagedSharpeReturn",
            f.circuit_hits_1y AS "circuitHits"
     FROM adjusted.screen_factor f
     JOIN core.daily_bar b ON b.security_id = f.security_id AND b.trade_date = f.trade_date
     LEFT JOIN LATERAL (
       SELECT issue_size FROM core.issue_size
       WHERE security_id = f.security_id AND trade_date <= f.trade_date
       ORDER BY trade_date DESC LIMIT 1
     ) i ON true
     LEFT JOIN core.security_symbol s ON s.security_id = f.security_id AND s.to_date = 'infinity'
     LEFT JOIN core.security_name n ON n.security_id = f.security_id
     WHERE f.trade_date = $1 AND ${rankBy} IS NOT NULL
       AND f.in_universe
       AND f.series = ANY($2)
       AND f.median_turnover_1y >= $3
       AND ($4::float8 IS NULL OR f.absolute_return_1y >= $4)
       AND (NOT $5 OR f.close > f.ma_200)
       AND ($6::float8 IS NULL OR f.close >= $6 * f.high_52w)
       AND ($7::int IS NULL OR f.circuit_hits_1y <= $7)
     ORDER BY ${rankBy} ${order}, COALESCE(s.symbol, f.symbol)`,
    [
      tradeDate,
      screen.series,
      screen.minMedianTurnover,
      screen.minAbsoluteReturn ?? null,
      screen.aboveMa200 ?? false,
      screen.minShareOf52wHigh ?? null,
      screen.maxCircuitHits ?? null,
    ],
  );

  return { tradingDays, tradeDate, securities: rows.map((r, i) => ({ rank: i + 1, ...r })) };
}
