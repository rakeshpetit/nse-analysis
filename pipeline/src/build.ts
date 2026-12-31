import type pg from "pg";
import {
  planAdjustments,
  barsAroundFrom,
  writePendingFile,
  type AdjustmentPlan,
  type TypedAction,
  type RejectedInterpretation,
  type SkippedAction,
} from "./adjustments";
import { BENCHMARK_INDEX_NAME, FACTOR_START_DATE, JUMP_THRESHOLD, PRICE_STEP, RESUMED_TRADING_GAP_DAYS, RIGHTS_ENTITLEMENT_SYMBOL_PATTERN } from "./config";
import { assertAddedActionsApply, assertRenamesApply, assertSymbolReusesApply, dismissBreaks, loadDecisions } from "./decisions";
import { dropEmptySecurities, loadCompanies, loadSecurities, loadSymbolChanges, writeSecurities, writeSecurityNames } from "./securities";
import { withTransaction, type Db } from "./db";
import { buildScreenFactors } from "./screenFactors";

export interface BuildOptions {
  startDate: string;
  /** The first Trading Day that gets Factors. Defaults to the configured date. */
  factorStartDate?: string;
  /** Directory holding `corporate-actions/*.json` and `action-interpretations.csv`. Without it nothing is adjusted. */
  referenceDir?: string;
  /** Move (as a fraction) beyond which an unexplained price change is a Suspected Break. Defaults to the configured threshold. */
  jumpThreshold?: number;
  /** Directory holding the git-tracked `decisions.csv` (Review Decisions). Without it nothing is decided. */
  reviewDir?: string;
}

export interface BuildResult {
  bars: number;
  /** Corporate Actions in the window that produced no Adjustment Factor, and why. */
  skippedActions: SkippedAction[];
  /** Distinct in-window descriptions still needing an Action Interpretation (also written to the pending file). */
  pendingTexts: string[];
  /** Action Interpretations with the wrong shape: not applied, held for the review queue (#0006). */
  rejectedInterpretations: RejectedInterpretation[];
  /** Review Decisions read from `decisions.csv` and applied. */
  decisions: number;
}

/** Trimmed text, with NSE's "no value" markers (blank, "-") as NULL. */
const nullIfBlank = (col: string) => `NULLIF(NULLIF(btrim(${col}), ''), '-')`;

/** Where staged.omitted_price_row holds a bar's values, by their staged.bhavcopy_row column. It has none of the others. */
const OMITTED_PRICE_VALUES: Record<string, string> = {
  prev_close: nullIfBlank("prev_cl_pr"),
  open_price: nullIfBlank("open_price"),
  high_price: nullIfBlank("high_price"),
  low_price: nullIfBlank("low_price"),
  close_price: nullIfBlank("close_price"),
  ttl_trd_qnty: nullIfBlank("net_trdqty"),
  turnover_lacs: `round(${nullIfBlank("net_trdval")}::numeric / 100000, 2)::text`,
  no_of_trades: nullIfBlank("trades"),
};

/** Staged columns holding a bar's values, as named in staged.bhavcopy_row. */
const VALUE_COLUMNS = [
  "prev_close",
  "open_price",
  "high_price",
  "low_price",
  "last_price",
  "close_price",
  "avg_price",
  "ttl_trd_qnty",
  "turnover_lacs",
  "no_of_trades",
  "deliv_qty",
  "deliv_per",
] as const;

/**
 * Staged Rows in scope, normalised: padding and "no value" markers removed, and
 * the Trading Day taken from the date inside the file (never the file name).
 */
const IN_SCOPE_ROWS = `
  SELECT source_file, line_number,
         btrim(symbol) AS symbol,
         btrim(series) AS series,
         to_date(btrim(date1), 'DD-Mon-YYYY') AS trade_date,
         ${VALUE_COLUMNS.map((c) => `${nullIfBlank(c)} AS ${c}`).join(", ")}
  FROM staged.bhavcopy_row
  WHERE to_date(btrim(date1), 'DD-Mon-YYYY') >= $1::date
  UNION ALL
  SELECT source_file, line_number, btrim(symbol), btrim(series), trade_date,
         ${VALUE_COLUMNS.map((c) => OMITTED_PRICE_VALUES[c] ?? "NULL").join(", ")}
  FROM staged.omitted_price_row
  WHERE trade_date >= $1::date`;

/**
 * In-scope bars (EQ and BE only) with the Security each belongs to: the one holding the
 * symbol on that Trading Day. Series plays no part, so a move between EQ and BE keeps it.
 */
const SCOPED_BARS = `(${IN_SCOPE_ROWS}) n
  CROSS JOIN LATERAL (
    SELECT s.security_id FROM core.security_symbol s
    WHERE s.symbol = n.symbol AND s.from_date <= n.trade_date
    ORDER BY s.from_date DESC LIMIT 1
  ) holder
  WHERE n.series IN ('EQ', 'BE')`;

/**
 * Issue Size per Security per Trading Day, from the Market Cap Files, for EQ and BE only. The
 * totals lines (Symbol Listed/Permitted/Total, blank Series) and every other series fall out of the
 * series filter; a symbol that never has a Daily Bar is no Security and is dropped. The Trading Day is
 * the date inside the file. The Security is the one holding the symbol that day, as for Daily Bars.
 */
const ISSUE_SIZES = `
  INSERT INTO core.issue_size (security_id, symbol, trade_date, series, issue_size, file_market_cap)
  SELECT DISTINCT ON (holder.security_id, n.trade_date)
         holder.security_id, n.symbol, n.trade_date, n.series, n.issue_size::bigint, n.market_cap::numeric
  FROM (
    SELECT source_file, line_number, btrim(symbol) AS symbol, btrim(series) AS series,
           to_date(NULLIF(btrim(trade_date), ''), 'DD Mon YYYY') AS trade_date,
           ${nullIfBlank("issue_size")} AS issue_size, ${nullIfBlank("market_cap")} AS market_cap
    FROM staged.mcap_row
  ) n
  CROSS JOIN LATERAL (
    SELECT s.security_id FROM core.security_symbol s
    WHERE s.symbol = n.symbol AND s.from_date <= n.trade_date
    ORDER BY s.from_date DESC LIMIT 1
  ) holder
  WHERE n.series IN ('EQ', 'BE') AND n.trade_date >= $1::date
  ORDER BY holder.security_id, n.trade_date, n.source_file, n.line_number`;

const BENCHMARK_CLOSES = `
  INSERT INTO core.benchmark_close (trade_date, close)
  SELECT DISTINCT ON (trade_date) trade_date, ${nullIfBlank("close_price")}::numeric
  FROM staged.index_row
  WHERE lower(btrim(security)) = lower($2) AND trade_date >= $1::date
    AND ${nullIfBlank("close_price")} IS NOT NULL
  ORDER BY trade_date, source_file, line_number`;

/** A Security has one Daily Bar a day. Two (e.g. under its old and new symbol) mean the symbol change dates are wrong. */
async function assertOneBarPerSecurityDay(client: pg.PoolClient, startDate: string): Promise<void> {
  const { rows } = await client.query<{ security_id: string; trade_date: string; bars: string }>(
    `SELECT security_id, trade_date::text, string_agg(DISTINCT symbol || ' ' || series, ', ') AS bars
     FROM ${SCOPED_BARS}
     GROUP BY security_id, trade_date
     HAVING count(DISTINCT (symbol, series)) > 1
     ORDER BY trade_date, security_id LIMIT 20`,
    [startDate],
  );
  if (rows.length === 0) return;
  throw new Error(
    `A Security has more than one Daily Bar on a Trading Day:\n` +
      rows.map((r) => `  ${r.trade_date} ${r.security_id}: ${r.bars}`).join("\n"),
  );
}

/**
 * Quality Flags: one row per (bar, flag name). The names are stable; analyses
 * pick which to exclude. Open/last/close are only checked against the range when
 * the range itself is sane (high >= low), so an inverted bar carries just
 * high_below_low rather than a pile of knock-on flags.
 */
const FLAG_BARS = `
  INSERT INTO core.daily_bar_flag (symbol, trade_date, flag)
  SELECT b.symbol, b.trade_date, f.flag
  FROM core.daily_bar b
  CROSS JOIN LATERAL (VALUES
    ('high_below_low',         b.high < b.low),
    ('open_outside_range',     b.high >= b.low AND b.open  NOT BETWEEN b.low AND b.high),
    ('close_outside_range',    b.high >= b.low AND b.close NOT BETWEEN b.low AND b.high),
    ('last_outside_range',     b.high >= b.low AND b.last  NOT BETWEEN b.low AND b.high),
    ('zero_qty_nonzero_price', b.traded_qty = 0
                               AND (b.open <> 0 OR b.high <> 0 OR b.low <> 0 OR b.last <> 0 OR b.close <> 0))
  ) AS f(flag, raised)
  WHERE f.raised`;

/**
 * Adjusted Prices: each Daily Bar divided (prices) or multiplied (quantities) by
 * the cumulative factor of the first ex-date after it, so bars on or after the
 * last ex-date, and a symbol with no actions, keep factor 1. Whether the
 * ex-date itself was a Trading Day for the symbol does not matter: only bars
 * strictly before it are touched.
 */
const ADJUST_BARS = `
  INSERT INTO adjusted.daily_bar
    (security_id, symbol, trade_date, series, factor, prev_close, open, high, low, last, close,
     avg_price, traded_qty, turnover_lacs, trades, delivery_qty, delivery_pct)
  SELECT b.security_id, b.symbol, b.trade_date, b.series, f.num / f.den,
         b.prev_close * f.den / f.num,
         b.open * f.den / f.num,
         b.high * f.den / f.num,
         b.low * f.den / f.num,
         b.last * f.den / f.num,
         b.close * f.den / f.num,
         b.avg_price * f.den / f.num,
         b.traded_qty * f.num / f.den,
         b.turnover_lacs,
         b.trades,
         b.delivery_qty * f.num / f.den,
         b.delivery_pct
  FROM core.daily_bar b
  CROSS JOIN LATERAL (
    SELECT coalesce(min(cumulative_num), 1) AS num, coalesce(min(cumulative_den), 1) AS den
    FROM (
      SELECT cumulative_num, cumulative_den
      FROM adjusted.adjustment_factor a
      WHERE a.security_id = b.security_id AND a.ex_date > b.trade_date
      ORDER BY a.ex_date
      LIMIT 1
    ) next_ex_date
  ) f`;

export async function writeCorporateActions(client: pg.PoolClient, actions: TypedAction[]): Promise<void> {
  await client.query("TRUNCATE adjusted.corporate_action");
  await client.query(
    `INSERT INTO adjusted.corporate_action (security_id, symbol, ex_date, type, description, share_ratio_num, share_ratio_den)
     SELECT a.security_id,
            (SELECT s.symbol FROM core.security_symbol s
             WHERE s.security_id = a.security_id AND s.from_date <= a.ex_date ORDER BY s.from_date DESC LIMIT 1),
            a.ex_date, a.type, a.description, a.share_ratio_num, a.share_ratio_den
     FROM unnest($1::text[], $2::date[], $3::text[], $4::text[], $5::numeric[], $6::numeric[])
       AS a(security_id, ex_date, type, description, share_ratio_num, share_ratio_den)`,
    [
      actions.map((a) => a.securityId),
      actions.map((a) => a.exDate),
      actions.map((a) => a.type),
      actions.map((a) => a.description.trim()),
      actions.map((a) => a.shareRatio?.num.toString() ?? null),
      actions.map((a) => a.shareRatio?.den.toString() ?? null),
    ],
  );
}

async function buildAdjusted(client: pg.PoolClient, plan: AdjustmentPlan): Promise<void> {
  await client.query("TRUNCATE adjusted.daily_bar, adjusted.adjustment_factor");
  await client.query(
    `INSERT INTO adjusted.adjustment_factor
       (security_id, symbol, ex_date, factor_num, factor_den, cumulative_num, cumulative_den, jump_num, jump_den)
     SELECT f.security_id,
            (SELECT s.symbol FROM core.security_symbol s
             WHERE s.security_id = f.security_id AND s.from_date <= f.ex_date ORDER BY s.from_date DESC LIMIT 1),
            f.ex_date, f.factor_num, f.factor_den, f.cumulative_num, f.cumulative_den, f.jump_num, f.jump_den
     FROM unnest($1::text[], $2::date[], $3::numeric[], $4::numeric[], $5::numeric[], $6::numeric[],
                 $7::numeric[], $8::numeric[])
       AS f(security_id, ex_date, factor_num, factor_den, cumulative_num, cumulative_den, jump_num, jump_den)`,
    [
      plan.factors.map((f) => f.securityId),
      plan.factors.map((f) => f.exDate),
      plan.factors.map((f) => f.factor.num.toString()),
      plan.factors.map((f) => f.factor.den.toString()),
      plan.factors.map((f) => f.cumulative.num.toString()),
      plan.factors.map((f) => f.cumulative.den.toString()),
      plan.factors.map((f) => f.jump.num.toString()),
      plan.factors.map((f) => f.jump.den.toString()),
    ],
  );
  await writeCorporateActions(client, plan.typedActions);
  await client.query(ADJUST_BARS);
}

/** Needs Adjustment Factors, so runs after the Adjusted layer is built. */
async function flagPrevClose(client: pg.PoolClient): Promise<void> {
  await client.query(FLAG_PREV_CLOSE);
}

async function buildReviewLeads(client: pg.PoolClient, jumpThreshold: number): Promise<void> {
  await client.query("TRUNCATE adjusted.suspected_break");
  await client.query(SUSPECTED_BREAKS, [jumpThreshold, RIGHTS_ENTITLEMENT_SYMBOL_PATTERN, PRICE_STEP]);
  await client.query("TRUNCATE adjusted.action_without_jump");
  await client.query(ACTIONS_WITHOUT_JUMP, [jumpThreshold, RESUMED_TRADING_GAP_DAYS]);
}

/**
 * Suspected Breaks: Adjusted Prices already carry every applied Adjustment
 * Factor, so a move still bigger than the threshold (open or close against the
 * previous Daily Bar's close, up or down) is one no applied action explains.
 * Rights-entitlement tickers and moves of one price step are left out (pipeline/README.md, "Review queue").
 */
const SUSPECTED_BREAKS = `
  INSERT INTO adjusted.suspected_break
    (security_id, symbol, trade_date, prev_trade_date, prev_close, open, close, open_change, close_change)
  SELECT security_id, pairs.symbol, trade_date, prev_trade_date, pairs.prev_close, pairs.open, pairs.close,
         pairs.open / pairs.prev_close - 1, pairs.close / pairs.prev_close - 1
  FROM (
    SELECT security_id, symbol, trade_date, open, close,
           lag(trade_date) OVER w AS prev_trade_date,
           lag(close) OVER w AS prev_close
    FROM adjusted.daily_bar
    WINDOW w AS (PARTITION BY security_id ORDER BY trade_date)
  ) pairs
  JOIN core.daily_bar unadjusted USING (security_id, trade_date)
  WHERE pairs.prev_close > 0
    AND pairs.symbol !~ $2
    AND (abs(pairs.open / pairs.prev_close - 1) > $1 OR abs(pairs.close / pairs.prev_close - 1) > $1)
    AND (pairs.close = 0 OR round(
      greatest(abs(pairs.open - pairs.prev_close), abs(pairs.close - pairs.prev_close)) * unadjusted.close / pairs.close, 4
    ) > $3)`;

/**
 * Applied actions with no visible jump (a rights issue at or above its prior
 * close expects none, so is not reported). Compares the last unadjusted bar before
 * the ex-date with the first bar on or after it. The jump is visible when the
 * ratio of the previous close to the open, or to the close, is within the
 * threshold (as a fraction of the factor) of the factor. Actions with no bar on
 * either side have nothing to compare and are not reported. Nor are actions during a
 * long gap in trading: the price moved for other reasons too, and a Suspected Break
 * covers what the factor doesn't explain.
 */
const ACTIONS_WITHOUT_JUMP = `
  INSERT INTO adjusted.action_without_jump
    (security_id, symbol, ex_date, factor, prev_trade_date, prev_close, trade_date, open, close)
  SELECT security_id, symbol, ex_date, factor, prev_trade_date, prev_close, trade_date, open, close
  FROM (
    SELECT a.security_id, a.symbol, a.ex_date, a.jump_num / a.jump_den AS factor,
           p.trade_date AS prev_trade_date, p.close AS prev_close,
           n.trade_date, n.open, n.close
    FROM adjusted.adjustment_factor a
    CROSS JOIN LATERAL (
      SELECT trade_date, close FROM core.daily_bar b
      WHERE b.security_id = a.security_id AND b.trade_date < a.ex_date
      ORDER BY b.trade_date DESC LIMIT 1
    ) p
    CROSS JOIN LATERAL (
      SELECT trade_date, open, close FROM core.daily_bar b
      WHERE b.security_id = a.security_id AND b.trade_date >= a.ex_date
      ORDER BY b.trade_date LIMIT 1
    ) n
    WHERE a.jump_num <> a.jump_den AND p.close > 0 AND n.trade_date - p.trade_date <= $2
  ) pairs
  WHERE NOT coalesce(abs(prev_close / nullif(open, 0) / factor - 1) <= $1, false)
    AND NOT coalesce(abs(prev_close / nullif(close, 0) / factor - 1) <= $1, false)`;

/**
 * Quality Flag `prev_close_mismatch`: a bar's prev close should be the previous
 * Daily Bar's close. NSE never adjusts prev close on ex-dates, so a bar whose
 * period since the previous bar contains the ex-date of an applied price-changing
 * action is allowed to differ. Prices are quoted to two decimals, hence the tolerance.
 */
const FLAG_PREV_CLOSE = `
  INSERT INTO core.daily_bar_flag (symbol, trade_date, flag)
  SELECT symbol, trade_date, 'prev_close_mismatch'
  FROM (
    SELECT security_id, symbol, trade_date, prev_close,
           lag(close) OVER w AS previous_close,
           lag(trade_date) OVER w AS previous_date
    FROM core.daily_bar
    WINDOW w AS (PARTITION BY security_id ORDER BY trade_date)
  ) pairs
  WHERE previous_close IS NOT NULL
    AND abs(prev_close - previous_close) > 0.005
    AND NOT EXISTS (
      SELECT 1 FROM adjusted.adjustment_factor a
      WHERE a.security_id = pairs.security_id AND a.factor_num <> a.factor_den
        AND a.ex_date > pairs.previous_date AND a.ex_date <= pairs.trade_date
    )`;

const MAX_REPORTED_CONFLICTS = 20;

type Normalised = Record<string, string | number | null>;

interface ConflictRow {
  trade_date: string;
  symbol: string;
  series: string;
  a: Normalised;
  b: Normalised;
}

/**
 * Different Raw Files may claim the same Trading Day (holiday-named copies,
 * misdated files). That is fine while every row they share agrees. When two
 * files disagree on a row we cannot tell which is right, so the build stops.
 */
async function assertNoConflicts(client: pg.PoolClient, startDate: string): Promise<void> {
  const { rows } = await client.query<ConflictRow>(
    `WITH n AS (${IN_SCOPE_ROWS})
     SELECT a.trade_date::text AS trade_date, a.symbol, a.series,
            to_jsonb(a) AS a, to_jsonb(b) AS b
     FROM n a
     JOIN n b ON b.trade_date = a.trade_date
             AND b.symbol = a.symbol
             AND b.series = a.series
             AND (b.source_file, b.line_number) > (a.source_file, a.line_number)
     WHERE ${VALUE_COLUMNS.map((c) => `a.${c} IS DISTINCT FROM b.${c}`).join(" OR ")}
     ORDER BY a.trade_date, a.symbol, a.series, a.source_file, a.line_number, b.source_file, b.line_number`,
    [startDate],
  );
  if (rows.length === 0) return;

  const show = (v: unknown) => (v === null ? "(none)" : String(v));
  const lines = rows.slice(0, MAX_REPORTED_CONFLICTS).map(({ trade_date, symbol, series, a, b }) => {
    const diffs = VALUE_COLUMNS.filter((c) => a[c] !== b[c]).map(
      (c) => `${c}: ${show(a[c])} vs ${show(b[c])}`,
    );
    return (
      `  ${trade_date} ${symbol} ${series}: ${a.source_file}:${a.line_number} vs ` +
      `${b.source_file}:${b.line_number}\n    ${diffs.join("; ")}`
    );
  });
  const more =
    rows.length > MAX_REPORTED_CONFLICTS
      ? `\n  ... and ${rows.length - MAX_REPORTED_CONFLICTS} more`
      : "";
  throw new Error(
    `Raw Files disagree on ${rows.length} row(s) for the same Trading Day:\n${lines.join("\n")}${more}`,
  );
}

/**
 * Rebuilds core.daily_bar from scratch out of staged.bhavcopy_row, in one
 * transaction. Daily Bars are derived and unadjusted: nothing is edited in
 * place, so running it again always reproduces the same bars. Raw Files that
 * agree on a Trading Day collapse into one bar per symbol; ones that disagree
 * make the build fail before anything changes.
 */
export async function build(db: Db, opts: BuildOptions): Promise<BuildResult> {
  const decisions = await loadDecisions(opts.reviewDir);
  let plan: AdjustmentPlan = { factors: [], typedActions: [], skipped: [], pendingTexts: [], rejected: [], pendingDemergers: [], dividends: [], rightsIssues: [] };
  const result = await withTransaction(db, async (client) => {
    await assertNoConflicts(client, opts.startDate);
    await client.query("TRUNCATE core.security, core.security_symbol, core.security_name, core.daily_bar, core.daily_bar_flag, core.issue_size, core.benchmark_close");
    const { rows: barSymbols } = await client.query<{ symbol: string }>(
      `SELECT DISTINCT symbol FROM (${IN_SCOPE_ROWS}) n WHERE series IN ('EQ', 'BE')`,
      [opts.startDate],
    );
    const renames = decisions.filter((d) => d.kind === "symbol_renamed");
    const symbolChanges = [
      ...(opts.referenceDir ? await loadSymbolChanges(opts.referenceDir, opts.startDate) : []),
      ...renames.map((r) => ({ oldSymbol: r.oldSymbol, newSymbol: r.symbol, effective: r.date })),
    ];
    const symbolReuses = decisions.filter((d) => d.kind === "symbol_reused");
    await writeSecurities(
      client,
      barSymbols.map((r) => r.symbol),
      symbolChanges,
      symbolReuses,
    );
    await assertOneBarPerSecurityDay(client, opts.startDate);
    const res = await client.query(
      `INSERT INTO core.daily_bar
         (security_id, symbol, trade_date, series, prev_close, open, high, low, last, close,
          avg_price, traded_qty, turnover_lacs, trades, delivery_qty, delivery_pct)
       SELECT DISTINCT ON (symbol, trade_date, series)
              security_id, symbol, trade_date, series,
              prev_close::numeric,
              open_price::numeric,
              high_price::numeric,
              low_price::numeric,
              last_price::numeric,
              close_price::numeric,
              avg_price::numeric,
              ttl_trd_qnty::bigint,
              turnover_lacs::numeric,
              no_of_trades::bigint,
              deliv_qty::bigint,
              deliv_per::numeric
       FROM ${SCOPED_BARS}
       ORDER BY symbol, trade_date, series, source_file, line_number`,
      [opts.startDate],
    );
    await assertSymbolReusesApply(client, symbolReuses);
    await assertRenamesApply(client, [...renames, ...decisions.filter((d) => d.kind === "reject_rename")]);
    await dropEmptySecurities(client);
    await writeSecurityNames(client, opts.referenceDir ? await loadCompanies(opts.referenceDir) : new Map());
    await client.query(ISSUE_SIZES, [opts.startDate]);
    await client.query(BENCHMARK_CLOSES, [opts.startDate, BENCHMARK_INDEX_NAME]);
    const securities = await loadSecurities(client);
    await client.query(FLAG_BARS);
    // Rights issues are priced from the Daily Bars just built, so the plan waits for them.
    if (opts.referenceDir) {
      plan = await planAdjustments(opts.referenceDir, opts.startDate, decisions, securities, barsAroundFrom(client));
    }
    await assertAddedActionsApply(client, decisions.filter((d) => d.kind === "add_action"), securities);
    await buildAdjusted(client, plan);
    await buildScreenFactors(client, opts.factorStartDate ?? FACTOR_START_DATE);
    await flagPrevClose(client);
    await buildReviewLeads(client, opts.jumpThreshold ?? JUMP_THRESHOLD);
    await dismissBreaks(client, decisions.filter((d) => d.kind === "dismiss_break"), securities);
    return {
      bars: res.rowCount ?? 0,
      skippedActions: plan.skipped,
      pendingTexts: plan.pendingTexts,
      rejectedInterpretations: plan.rejected,
      decisions: decisions.length,
    };
  });
  if (opts.referenceDir) await writePendingFile(opts.referenceDir, plan.pendingTexts);
  return result;
}
