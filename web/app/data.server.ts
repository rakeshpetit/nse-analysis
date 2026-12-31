import pg from "pg";
import type { ChartDates } from "./chartDates";
import { RANGE_MONTHS, type Range } from "./ranges";
import type { BacktestMarket, OpeningTrade, RankingDay, SecurityHistory } from "./backtest";
import type { ExitLimits } from "./exitLimits";
import type { CorporateAction } from "./pendingActions";
import type { NavMarket } from "./portfolioNav";
import type { DatedClose, PortfolioMarket, PricedSecurity } from "./portfolioPerformance";
import { checkLimits, describeBrokenLimits, describeFailedLimit, shortWindowName, type RankingFactor, type Screen } from "./screens";

/**
 * Every query of the pipeline's database lives in this module (ADR 0004). It reads the pipeline's
 * tables and never writes: connections are opened with default_transaction_read_only=on.
 */
export type Db = pg.Pool;

/** A pool whose every transaction is read-only, so an accidental write fails. */
export function openDb(url = process.env.DATABASE_URL): Db {
  if (!url) {
    throw new Error("DATABASE_URL is not set, e.g. postgres://localhost/nse_pipeline");
  }
  const pool = new pg.Pool({
    connectionString: url,
    options: "-c default_transaction_read_only=on",
  });
  // Unhandled, a dropped idle connection (a data upload swapping the database) ends the process.
  pool.on("error", (error) => console.error("Database connection lost:", error.message));
  return pool;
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
export async function companyPrices(
  db: Db,
  symbol: string,
  dates: ChartDates["shown"],
): Promise<CompanyPrices | null> {
  const { rows: found } = await db.query<{ security_id: string; name: string }>(
    `SELECT s.security_id, COALESCE(n.name, s.symbol) AS name
     FROM core.security_symbol s
     LEFT JOIN core.security_name n ON n.security_id = s.security_id
     WHERE s.symbol = $1 AND s.to_date = 'infinity'`,
    [symbol],
  );
  const securityId = found[0]?.security_id;
  if (securityId === undefined) return null;

  if (!dates) return { symbol, name: found[0]!.name, bars: [] };

  const { rows } = await db.query<PriceBar>(
    `SELECT trade_date::text AS date, open::float8 AS open, high::float8 AS high,
            low::float8 AS low, close::float8 AS close, traded_qty::float8 AS volume
     FROM adjusted.daily_bar
     WHERE security_id = $1
       AND trade_date BETWEEN $2 AND $3
     ORDER BY trade_date`,
    [securityId, dates.from, dates.to],
  );
  return { symbol, name: found[0]!.name, bars: rows };
}

/** Every day with a Daily Bar, oldest first. */
export async function tradingDays(db: Db): Promise<string[]> {
  // Hops from day to day along the index rather than reading every bar.
  const { rows } = await db.query<{ day: string }>(
    `WITH RECURSIVE days AS (
       SELECT min(trade_date) AS day FROM core.daily_bar
       UNION ALL
       SELECT (SELECT min(trade_date) FROM core.daily_bar WHERE trade_date > days.day)
       FROM days WHERE days.day IS NOT NULL
     )
     SELECT day::text AS day FROM days WHERE day IS NOT NULL`,
  );
  return rows.map((r) => r.day);
}

export interface SecuritySymbol {
  symbol: string;
  /** Company name; the symbol where none is known. */
  name: string;
}

/** Every symbol a Security has had, retired ones too. */
export async function securitySymbols(db: Db): Promise<SecuritySymbol[]> {
  const { rows } = await db.query<SecuritySymbol>(
    `SELECT DISTINCT s.symbol, COALESCE(n.name, s.symbol) AS name
     FROM core.security_symbol s
     LEFT JOIN core.security_name n ON n.security_id = s.security_id
     ORDER BY s.symbol`,
  );
  return rows;
}

/** The Security that had this symbol on a date (YYYY-MM-DD); null when none did. */
export async function securityIdOn(db: Db, symbol: string, date: string): Promise<string | null> {
  const { rows } = await db.query<{ security_id: string }>(
    `SELECT security_id FROM core.security_symbol
     WHERE symbol = $1 AND from_date <= $2::date AND to_date > $2::date`,
    [symbol, date],
  );
  return rows[0]?.security_id ?? null;
}

export interface ScreenedSecurity {
  rank: number;
  securityId: string;
  /** The Security's current symbol, even on a past Trading Day. */
  symbol: string;
  /** Company name; the symbol where none is known. */
  name: string;
  series: string;
  /** Market Cap in ₹ crore; null when no Issue Size is known by that day. */
  marketCapCr: number | null;
  absoluteReturn: number;
  /** This, Beta and Volatility cover the Screen's Ranking Window, or 1y when it has none. Null when the Volatility is zero. */
  sharpeReturn: number | null;
  beta: number | null;
  volatility: number;
  positiveDays: number | null;
  ma200: number | null;
  /** Adjusted close. */
  close: number;
  averagedSharpeReturn: number | null;
  /** Circuit Hits over 1y. */
  circuitHits: number | null;
  /** Median Turnover 1y in ₹ crore. */
  medianTurnoverCr: number | null;
  /** Distance from 52-week High, in percent. */
  below52wHigh: number | null;
}

export interface ScreenResult {
  /** Every Trading Day that has Factors, newest first. */
  tradingDays: string[];
  /** The Trading Day of this result; null when no Factors are built yet. */
  tradeDate: string | null;
  /** Every passing Security, in rank order. */
  securities: ScreenedSecurity[];
  /** Symbols, sorted, of Securities that break no limit but have no value for one. */
  symbolsMissingValue: string[];
}

function rankingColumn({ rankBy, rankingWindow }: Screen): string {
  const windowName = shortWindowName(rankingWindow ?? 12);
  const columns: Record<RankingFactor, string> = {
    sharpeReturn: `sharpe_return_${windowName}`,
    averagedSharpeReturn: "averaged_sharpe_return",
    volatility: `volatility_${windowName}`,
    beta: `beta_${windowName}`,
  };
  return columns[rankBy];
}

/** Every Trading Day that has Factors, newest first. */
export async function factorDays(db: Db): Promise<string[]> {
  const { rows } = await db.query<{ trade_date: string }>(
    "SELECT DISTINCT trade_date::text AS trade_date FROM adjusted.screen_factor ORDER BY trade_date DESC",
  );
  return rows.map((d) => d.trade_date);
}

/** The first Trading Day with Market Caps, or null when there are none. */
export async function firstMarketCapDay(db: Db): Promise<string | null> {
  const { rows } = await db.query<{ day: string | null }>("SELECT min(trade_date)::text AS day FROM core.issue_size");
  return rows[0]!.day;
}

type UnrankedSecurity = Omit<ScreenedSecurity, "rank">;

const screenedColumns = ({ rankingWindow = 12 }: Screen) => `
  f.security_id AS "securityId",
  COALESCE(s.symbol, f.symbol) AS symbol,
  COALESCE(n.name, s.symbol, f.symbol) AS name,
  f.series,
  (i.issue_size * b.close / 10000000)::float8 AS "marketCapCr",
  f.absolute_return_1y AS "absoluteReturn",
  f.sharpe_return_${shortWindowName(rankingWindow)} AS "sharpeReturn",
  f.beta_${shortWindowName(rankingWindow)} AS beta,
  f.volatility_${shortWindowName(rankingWindow)} AS volatility,
  f.positive_days_1y AS "positiveDays",
  f.ma_200 AS ma200,
  f.close::float8 AS close,
  f.averaged_sharpe_return AS "averagedSharpeReturn",
  f.circuit_hits_1y AS "circuitHits",
  (f.median_turnover_1y / 10000000)::float8 AS "medianTurnoverCr",
  ((f.high_52w - f.close::float8) * 100 / NULLIF(f.high_52w, 0))::float8 AS "below52wHigh"`;

const SCREENED_TABLES = `
  adjusted.screen_factor f
  JOIN core.daily_bar b ON b.security_id = f.security_id AND b.trade_date = f.trade_date
  LEFT JOIN LATERAL (
    SELECT issue_size FROM core.issue_size
    WHERE security_id = f.security_id AND trade_date <= f.trade_date
    ORDER BY trade_date DESC LIMIT 1
  ) i ON true
  LEFT JOIN core.security_symbol s ON s.security_id = f.security_id AND s.to_date = 'infinity'
  LEFT JOIN core.security_name n ON n.security_id = f.security_id`;

/** True of every Security when the Screen has no moving average filter. */
const passesMa = (screen: Screen) => (screen.aboveMa ? `COALESCE(f.close > f.ma_${screen.aboveMa}, false)` : "true");

/** Every Ranking Window asks for the 1y Factors, so that they all rank the same companies. */
const isRankable = (screen: Screen) => `(f.${rankingColumn(screen)} IS NOT NULL AND f.volatility_1y IS NOT NULL)`;

/** What a Security needs before its limits are checked. */
const eligible = (screen: Screen, seriesParam: string) =>
  `${isRankable(screen)} AND f.in_universe AND f.series = ANY(${seriesParam}) AND ${passesMa(screen)}`;

const rankOrder = (screen: Screen) =>
  `f.${rankingColumn(screen)} ${screen.direction === "highestFirst" ? "DESC" : "ASC"}, COALESCE(s.symbol, f.symbol)`;

async function screenDay(
  db: Db,
  screen: Screen,
  tradeDate: string,
): Promise<Pick<ScreenResult, "securities" | "symbolsMissingValue">> {
  const { rows } = await db.query<UnrankedSecurity>(
    `SELECT ${screenedColumns(screen)}
     FROM ${SCREENED_TABLES}
     WHERE f.trade_date = $1 AND ${eligible(screen, "$2")}
     ORDER BY ${rankOrder(screen)}`,
    [tradeDate, screen.series],
  );

  const checked = rows.map((security) => ({ security, outcome: checkLimits(screen, security) }));
  return {
    securities: checked.filter((c) => c.outcome === "passes").map((c, i) => ({ rank: i + 1, ...c.security })),
    symbolsMissingValue: checked
      .filter((c) => c.outcome === "missing")
      .map((c) => c.security.symbol)
      .sort(),
  };
}

/**
 * A Screen Result for one Trading Day, by default the latest. Null when `date` is given but has
 * no Factors.
 */
export async function screenResult(db: Db, screen: Screen, date?: string): Promise<ScreenResult | null> {
  const tradingDays = await factorDays(db);
  // Matching against the list also keeps a malformed date out of the query.
  if (date !== undefined && !tradingDays.includes(date)) return null;
  const tradeDate = date ?? tradingDays[0];
  if (tradeDate === undefined) {
    return { tradingDays, tradeDate: null, securities: [], symbolsMissingValue: [] };
  }
  return { tradingDays, tradeDate, ...(await screenDay(db, screen, tradeDate)) };
}

/** `exitLimits` are only checked, never used to rank. */
export function backtestMarket(db: Db, screen: Screen, exitLimits: ExitLimits = { limits: {} }): BacktestMarket {
  const exitScreen: Screen = { ...screen, ...exitLimits };
  return {
    async rankingDay(day, heldIds) {
      const { rows } = await db.query<JudgedSecurity>(
        `SELECT ${screenedColumns(screen)}, f.in_universe AS "inUniverse", ${isRankable(screen)} AS "isRankable", ${passesMa(screen)} AS "passesMa",
                ${exitLimits.aboveMa ? `COALESCE(f.close <= f.ma_${exitLimits.aboveMa}, false)` : "false"} AS "breaksExitMa"
         FROM ${SCREENED_TABLES}
         WHERE f.trade_date = $1 AND ((${eligible(screen, "$2")}) OR f.security_id = ANY($3))
         ORDER BY ${rankOrder(screen)}`,
        [day, screen.series, heldIds],
      );
      const held = new Set(heldIds);
      const result: RankingDay = { ranking: [], pastExitLimit: new Set(), standings: new Map() };
      for (const row of rows) {
        const { securityId, symbol, name } = row;
        const entryFailure = whyNotScreened(screen, row);
        const brokenExitLimits = describeBrokenLimits(exitScreen, row);
        if (row.breaksExitMa) brokenExitLimits.unshift(`not above MA ${exitLimits.aboveMa}`);
        if (held.has(securityId)) {
          result.standings.set(securityId, {
            rank: row.isRankable ? result.ranking.length + 1 : null,
            entryFailure,
            leftUniverse: !row.inUniverse,
            brokenExitLimits,
          });
        }
        if (entryFailure !== null) continue;
        result.ranking.push({ securityId, symbol, name });
        if (brokenExitLimits.length > 0) result.pastExitLimit.add(securityId);
      }
      return result;
    },

    async openingTrades(day) {
      // Adjusted prices, so that an ex-date alone doesn't look like a move from the previous close.
      const { rows } = await db.query<OpeningTrade & { securityId: string }>(
        `SELECT b.security_id AS "securityId", b.open::float8 AS open,
                CASE WHEN a.high <> a.low THEN NULL
                     WHEN a.close > p.close THEN 'above'
                     WHEN a.close < p.close THEN 'below' END AS locked
         FROM core.daily_bar b
         JOIN adjusted.daily_bar a ON a.security_id = b.security_id AND a.trade_date = b.trade_date
         LEFT JOIN LATERAL (
           SELECT close FROM adjusted.daily_bar
           WHERE security_id = b.security_id AND trade_date < b.trade_date
           ORDER BY trade_date DESC LIMIT 1
         ) p ON true
         WHERE b.trade_date = $1`,
        [day],
      );
      return new Map(rows.map(({ securityId, open, locked }) => [securityId, { open, locked }]));
    },

    async histories(securityIds, from, to) {
      const [closes, factors] = await Promise.all([
        db.query<{ securityId: string; day: string; close: number }>(
          `SELECT security_id AS "securityId", trade_date::text AS day, close::float8 AS close
           FROM core.daily_bar WHERE security_id = ANY($1) AND trade_date BETWEEN $2 AND $3`,
          [securityIds, from, to],
        ),
        db.query<{ securityId: string; exDate: string; factor: number }>(
          `SELECT security_id AS "securityId", ex_date::text AS "exDate", factor::float8 AS factor
           FROM adjusted.adjustment_factor
           WHERE security_id = ANY($1) AND ex_date > $2 AND ex_date <= $3 AND factor <> 1
           ORDER BY ex_date`,
          [securityIds, from, to],
        ),
      ]);
      const histories = new Map<string, SecurityHistory>(
        securityIds.map((id) => [id, { closes: new Map(), factors: [] }]),
      );
      for (const { securityId, day, close } of closes.rows) histories.get(securityId)!.closes.set(day, close);
      for (const { securityId, ...factor } of factors.rows) histories.get(securityId)!.factors.push(factor);
      return histories;
    },
  };
}

type JudgedSecurity = UnrankedSecurity & { inUniverse: boolean; isRankable: boolean; passesMa: boolean; breaksExitMa: boolean };

/** Null when it is in the Screen Result. */
function whyNotScreened(screen: Screen, security: JudgedSecurity): string | null {
  if (!security.inUniverse) return "left the Universe";
  if (!screen.series.includes(security.series)) return `moved to Series ${security.series}`;
  if (!security.passesMa) return `not above MA ${screen.aboveMa}`;
  if (!security.isRankable) return "no value to rank by";
  return describeFailedLimit(screen, security) ?? null;
}

/** The Benchmark's closes by Trading Day. */
export async function benchmarkCloses(db: Db, from: string, to: string): Promise<Map<string, number>> {
  const { rows } = await db.query<{ day: string; close: number }>(
    `SELECT trade_date::text AS day, close::float8 AS close
     FROM core.benchmark_close WHERE trade_date BETWEEN $1 AND $2`,
    [from, to],
  );
  return new Map(rows.map(({ day, close }) => [day, close]));
}

/**
 * What values a Portfolio: the latest unadjusted close of each Security, as real quantities change
 * on an ex-date too. Benchmark closes start with the last one by `firstCashDate`, and there are none without it.
 */
export async function portfolioMarket(
  db: Db,
  securityIds: string[],
  firstCashDate: string | null,
): Promise<PortfolioMarket> {
  const latest = await db.query<{ priceDate: string | null }>(
    `SELECT max(trade_date)::text AS "priceDate" FROM core.daily_bar`,
  );
  const { priceDate } = latest.rows[0]!;
  const [securities, benchmark] = await Promise.all([
    db.query<{ securityId: string; symbol: string; name: string; date: string | null; close: number | null }>(
      `SELECT s.security_id AS "securityId", s.symbol, COALESCE(n.name, s.symbol) AS name,
              b.trade_date::text AS date, b.close::float8 AS close
       FROM core.security_symbol s
       LEFT JOIN core.security_name n ON n.security_id = s.security_id
       LEFT JOIN LATERAL (
         SELECT trade_date, close FROM core.daily_bar
         WHERE security_id = s.security_id
         ORDER BY trade_date DESC LIMIT 1
       ) b ON true
       WHERE s.security_id = ANY($1) AND s.to_date = 'infinity'`,
      [securityIds],
    ),
    db.query<{ day: string; close: number }>(
      `SELECT trade_date::text AS day, close::float8 AS close
       FROM core.benchmark_close
       WHERE $1::date IS NOT NULL AND trade_date <= $2::date
         AND trade_date >= COALESCE(
           (SELECT max(trade_date) FROM core.benchmark_close WHERE trade_date <= LEAST($1::date, $2::date)),
           $1::date)`,
      [firstCashDate, priceDate],
    ),
  ]);
  return {
    priceDate,
    securities: new Map(
      securities.rows.map(({ securityId, symbol, name, date, close }): [string, PricedSecurity] => [
        securityId,
        { symbol, name, lastClose: date === null || close === null ? null : { date, close } },
      ]),
    ),
    benchmark: new Map(benchmark.rows.map(({ day, close }) => [day, close])),
  };
}

/** What a Portfolio's NAV needs. Closes start with each Security's last one by `firstDate`. */
export async function navMarket(db: Db, securityIds: string[], firstDate: string): Promise<NavMarket> {
  const days = await tradingDays(db);
  const firstIndex = days.findIndex((day) => day >= firstDate);
  if (firstIndex === -1) return { tradingDays: [], closes: new Map(), benchmark: new Map() };
  const daysToShow = days.slice(Math.max(0, firstIndex - 1));
  const [closes, benchmark] = await Promise.all([
    db.query<{ securityId: string; date: string; close: number }>(
      `SELECT b.security_id AS "securityId", b.trade_date::text AS date, b.close::float8 AS close
       FROM unnest($1::text[]) AS owned (security_id)
       JOIN core.daily_bar b ON b.security_id = owned.security_id
        AND b.trade_date >= COALESCE(
          (SELECT max(trade_date) FROM core.daily_bar WHERE security_id = owned.security_id AND trade_date <= $2::date),
          $2::date)
       ORDER BY b.trade_date`,
      [securityIds, firstDate],
    ),
    benchmarkCloses(db, daysToShow[0]!, daysToShow.at(-1)!),
  ]);
  const closesById = new Map<string, DatedClose[]>(securityIds.map((id) => [id, []]));
  for (const { securityId, ...close } of closes.rows) closesById.get(securityId)!.push(close);
  return { tradingDays: daysToShow, closes: closesById, benchmark };
}

/** The unadjusted close of every Security that traded on a day. */
export async function closesOn(db: Db, day: string): Promise<Map<string, number>> {
  const { rows } = await db.query<{ securityId: string; close: number }>(
    `SELECT security_id AS "securityId", close::float8 AS close FROM core.daily_bar WHERE trade_date = $1`,
    [day],
  );
  return new Map(rows.map(({ securityId, close }) => [securityId, close]));
}

/** Those that have gone ex by the latest Trading Day: until then a Holding's close goes with its old quantity. */
export async function corporateActions(db: Db, securityIds: string[]): Promise<CorporateAction[]> {
  const { rows } = await db.query<Omit<CorporateAction, "shareRatio"> & { after: number | null; before: number | null }>(
    `SELECT security_id AS "securityId", symbol, ex_date::text AS "exDate", type, description,
            share_ratio_num::float8 AS after, share_ratio_den::float8 AS before
     FROM adjusted.corporate_action
     WHERE security_id = ANY($1) AND ex_date <= (SELECT max(trade_date) FROM core.daily_bar)
     ORDER BY ex_date, security_id, type, description`,
    [securityIds],
  );
  return rows.map(({ after, before, ...action }) => ({
    ...action,
    shareRatio: after === null || before === null ? null : { after, before },
  }));
}

export interface MarketHealthDay {
  /** Trading Day, YYYY-MM-DD. */
  date: string;
  /** How many Securities the day's measures cover. */
  securityCount: number;
  /** Percent of Securities with that average whose close is above it; null when none has it. */
  pctAboveMa20: number | null;
  pctAboveMa50: number | null;
  pctAboveMa100: number | null;
  pctAboveMa200: number | null;
  advances: number;
  declines: number;
  /** Percent of Securities with an Absolute Return 1y that is above zero; null when none has one. */
  pctPositiveReturn: number | null;
}

export interface MarketHealth {
  /** Every Trading Day with Factors in the range, oldest first. */
  days: MarketHealthDay[];
}

/** Median Turnover 1y, in rupees, a Security needs on a day to count towards Market Health. */
const MARKET_HEALTH_MIN_TURNOVER = 10_000_000;

/** Percent of the rows having `value` that also pass `passes`. */
const share = (value: string, passes: string) =>
  `(100.0 * count(*) FILTER (WHERE ${passes}) / NULLIF(count(${value}), 0))::float8`;

export async function marketHealth(db: Db, range: Range): Promise<MarketHealth> {
  const aboveAverage = [20, 50, 100, 200].map(
    (n) => `${share(`f.ma_${n}`, `f.close > f.ma_${n}`)} AS "pctAboveMa${n}"`,
  );
  const { rows } = await db.query<MarketHealthDay>(
    `WITH since AS (
       SELECT (max(trade_date) - make_interval(months => $1))::date AS trade_date FROM adjusted.screen_factor
     ),
     -- Factors exist for every Daily Bar from their first day, so only a Security's first row
     -- in the range has to look its previous close up.
     factor AS (
       SELECT f.*,
              COALESCE(
                lag(f.close) OVER (PARTITION BY f.security_id ORDER BY f.trade_date),
                (SELECT a.close FROM adjusted.daily_bar a
                 WHERE a.security_id = f.security_id AND a.trade_date < f.trade_date
                 ORDER BY a.trade_date DESC LIMIT 1)
              ) AS previous_close
       FROM adjusted.screen_factor f
       WHERE f.trade_date >= (SELECT trade_date FROM since)
     )
     SELECT f.trade_date::text AS date,
            count(*)::int AS "securityCount",
            ${aboveAverage.join(",\n            ")},
            (count(*) FILTER (WHERE f.close > f.previous_close))::int AS advances,
            (count(*) FILTER (WHERE f.close < f.previous_close))::int AS declines,
            ${share("f.absolute_return_1y", "f.absolute_return_1y > 0")} AS "pctPositiveReturn"
     FROM factor f
     WHERE f.in_universe
       AND f.median_turnover_1y >= $2
     GROUP BY f.trade_date
     ORDER BY f.trade_date`,
    [RANGE_MONTHS[range], MARKET_HEALTH_MIN_TURNOVER],
  );
  return { days: rows };
}
