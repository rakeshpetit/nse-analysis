import { createHash } from "node:crypto";
import { barsAroundFrom, planAdjustments, type AdjustmentPlan, type BarsAround, type Fraction, type RightsIssue } from "./adjustments";
import { RESUMED_TRADING_GAP_DAYS, SPLIT_RATIO_TOLERANCE, UNLISTED_SPLIT_RATIOS } from "./config";
import { loadDecisions, type Decision } from "./decisions";
import type { Db } from "./db";
import { probableRenames } from "./renames";
import { loadSecurities } from "./securities";

export type ReviewKind =
  | "suspected_break"
  | "break_after_gap"
  | "action_without_jump"
  | "demerger_estimate"
  | "probable_rename"
  | "no_interpretation"
  | "rejected_interpretation";

/** One Daily Bar near a review item: unadjusted open and close, and the Adjusted close. */
export interface PriceRow {
  tradeDate: string;
  open: string;
  close: string;
  adjustedClose: string;
}

/** One open item in the review queue. The ID is what a Review Decision refers to (#0007). */
export interface ReviewItem {
  id: string;
  kind: ReviewKind;
  /** One line saying what is open. */
  summary: string;
  detail: string[];
  symbol?: string;
  /** Suspected Break: the day of the jump. Action with no visible jump, or demerger estimate: its ex-date. */
  date?: string;
  /** Interpretation items: the exact Corporate Action description. */
  description?: string;
  /** Bars either side of `date`, for judging the item. */
  prices?: PriceRow[];
}

export interface ReviewOptions {
  startDate: string;
  referenceDir: string;
  /** Directory holding `decisions.csv`; decided items are not listed. */
  reviewDir?: string;
}

const BARS_BEFORE = 2;
const BARS_AFTER = 2;

/** A short key for a description text, stable across builds and runs. */
const descriptionKey = (description: string) => createHash("sha1").update(description).digest("hex").slice(0, 10);

const percent = (change: string) => {
  const p = Number(change) * 100;
  return `${p > 0 ? "+" : ""}${p.toFixed(1)}%`;
};

/** The bars before `date`, on it (or the first one after), and after it. */
async function pricesAround(db: Db, securityId: string, date: string): Promise<PriceRow[]> {
  const { rows } = await db.query<PriceRow>(
    `SELECT trade_date::text AS "tradeDate", open::text, close::text, adjusted_close::text AS "adjustedClose"
     FROM (
       (SELECT b.trade_date, b.open, b.close, a.close AS adjusted_close
        FROM core.daily_bar b JOIN adjusted.daily_bar a USING (security_id, trade_date)
        WHERE security_id = $1 AND trade_date < $2::date ORDER BY trade_date DESC LIMIT $3)
       UNION ALL
       (SELECT b.trade_date, b.open, b.close, a.close
        FROM core.daily_bar b JOIN adjusted.daily_bar a USING (security_id, trade_date)
        WHERE security_id = $1 AND trade_date >= $2::date ORDER BY trade_date LIMIT $4)
     ) bars ORDER BY trade_date`,
    [securityId, date, BARS_BEFORE, BARS_AFTER + 1],
  );
  return rows;
}

function interpretationItems(plan: AdjustmentPlan): ReviewItem[] {
  const missing = plan.pendingTexts.map<ReviewItem>((description) => ({
    id: `no-interpretation:${descriptionKey(description)}`,
    kind: "no_interpretation",
    summary: `no Action Interpretation for "${description}"`,
    description,
    detail: plan.skipped
      .filter((a) => a.description === description)
      .map((a) => `${a.exDate} ${a.symbol}`)
      .concat("run /interpret-corporate-actions"),
  }));
  const rejected = plan.rejected.map<ReviewItem>((r) => ({
    id: `rejected-interpretation:${descriptionKey(r.description)}`,
    kind: "rejected_interpretation",
    summary: `Action Interpretation for "${r.description}" rejected: ${r.reason}`,
    description: r.description,
    detail: [r.reason, "fix its row in reference/action-interpretations.csv"],
  }));
  return [...missing, ...rejected];
}

/** The price of a bar as shown to a person. */
const price = (text: string) => Number(text).toFixed(2);

async function demergerItems(db: Db, plan: AdjustmentPlan): Promise<ReviewItem[]> {
  const items: ReviewItem[] = [];
  for (const d of plan.pendingDemergers) {
    const confirm = `confirm with "confirm_demerger,demerger:${d.symbol}:${d.exDate},,,<factor>,,<note>" (leave factor blank to accept the estimate)`;
    const head = `${d.symbol} demerger going ex on ${d.exDate}`;
    const estimated = d.estimate && d.prev && d.next;
    items.push({
      id: `demerger:${d.symbol}:${d.exDate}`,
      kind: "demerger_estimate",
      summary: estimated
        ? `${head}: estimated factor ${(Number(d.estimate!.num) / Number(d.estimate!.den)).toFixed(4)}, not applied until confirmed`
        : `${head}: no estimate (no Daily Bar on both sides of the ex-date), not applied until confirmed`,
      detail: [
        estimated
          ? `Estimate: close ${price(d.prev!.close)} on ${d.prev!.tradeDate} ÷ open ${price(d.next!.open)} on ${d.next!.tradeDate}`
          : "Estimate: previous close ÷ ex-date open, which needs a Daily Bar before and on or after the ex-date",
        confirm,
      ],
      symbol: d.symbol,
      date: d.exDate,
      prices: await pricesAround(db, d.securityId, d.exDate),
    });
  }
  return items;
}

/** Pairs of Securities that look like one company, less those a person has ruled on. */
async function renameItems(db: Db, referenceDir: string, decisions: Decision[]): Promise<ReviewItem[]> {
  const rejected = new Set(decisions.flatMap((d) => (d.kind === "reject_rename" ? [`rename:${d.oldSymbol}:${d.symbol}:${d.date}`] : [])));
  return (await probableRenames(db, referenceDir)).flatMap<ReviewItem>((r) => {
    const id = `rename:${r.oldSymbol}:${r.newSymbol}:${r.firstDate}`;
    if (rejected.has(id)) return [];
    const change = percent(String(Number(r.firstOpen) / Number(r.lastClose) - 1));
    return [
      {
        id,
        kind: "probable_rename",
        summary: `${r.oldSymbol} stopped on ${r.lastDate} and ${r.newSymbol} started on ${r.firstDate}, with ISINs of the same company`,
        detail: [
          `Close ${price(r.lastClose)}, then open ${price(r.firstOpen)} (${change}, unadjusted)`,
          `ISINs: ${r.oldIsins.join(", ")}, then ${r.newIsins.join(", ")}`,
          `if the price carries on: "symbol_renamed,${id},,,,,<note>"`,
          `if the shares were cancelled or relisted at another price: "reject_rename,${id},,,,,<note>"`,
        ],
        symbol: r.newSymbol,
        date: r.firstDate,
      },
    ];
  });
}

/** The line suggesting an `add_action` when a break's drop is about that of a split. */
function splitHints(symbol: string, date: string, prevClose: number, open: number): string[] {
  const observed = prevClose / open;
  const ratio = UNLISTED_SPLIT_RATIOS.find((r) => Math.abs(observed / r - 1) <= SPLIT_RATIO_TOLERANCE);
  if (ratio === undefined) return [];
  return [
    `looks like a ${ratio}:1 split (previous close ÷ open = ${observed.toFixed(2)}): ` +
      `"add_action,break:${symbol}:${date},,,${ratio},split,${ratio}:1 split missing from NSE list"`,
  ];
}

/** A Suspected Break's kind and wording, by whether the price moved between neighbouring days or across a long gap. */
function breakWording(symbol: string, date: string, prevDate: string, gapDays: number) {
  if (gapDays <= RESUMED_TRADING_GAP_DAYS) {
    return {
      kind: "suspected_break" as const,
      summary: `${symbol} jumped on ${date} and no applied Corporate Action explains it`,
      hints: [],
    };
  }
  return {
    kind: "break_after_gap" as const,
    summary: `${symbol} resumed trading on ${date} after ${gapDays} days, at a price no applied Corporate Action explains`,
    hints: [
      `${gapDays} days since the previous Daily Bar (${prevDate})`,
      `if the symbol now belongs to another company: "symbol_reused,break:${symbol}:${date},,,,,<note>"`,
    ],
  };
}

/** The lines about what NSE lists as going ex after `prevDate`, up to and including a Suspected Break's `date`. */
async function exDateHints(
  barsAround: BarsAround,
  plan: AdjustmentPlan,
  securityId: string,
  prevDate: string,
  date: string,
): Promise<string[]> {
  const inBreak = (e: { securityId: string; exDate: string }) =>
    e.securityId === securityId && e.exDate > prevDate && e.exDate <= date;
  const hints = plan.dividends.filter(inBreak).map((d) => `"${d.description}" goes ex on ${d.exDate}`);
  for (const rights of plan.rightsIssues.filter(inBreak)) {
    hints.push(...(await rightsHints(barsAround, plan, rights)));
  }
  return hints;
}

/** TERP's factor beside the one the market showed: a deep-discount issue often moves by much less. */
async function rightsHints(barsAround: BarsAround, plan: AdjustmentPlan, rights: RightsIssue): Promise<string[]> {
  const { prev, next } = await barsAround(rights.securityId, rights.exDate);
  if (!prev || !next || !(Number(next.open) > 0)) return [];
  const shown = ({ num, den }: Fraction) => (Number(num) / Number(den)).toFixed(4);
  const terp = shown(rights.terpFactor);
  const applied = shown(plan.factors.find((f) => f.securityId === rights.securityId && f.exDate === rights.exDate)!.factor);
  return [
    `rights issue going ex on ${rights.exDate}: TERP factor ${terp}, ` +
      `observed factor ${(Number(prev.close) / Number(next.open)).toFixed(4)} ` +
      `(previous close ${price(prev.close)} ÷ ex-date open ${price(next.open)})` +
      (applied === terp ? "" : `; factor applied that day ${applied}`),
  ];
}

/**
 * Every open item for a human, from the latest `build`: Suspected Breaks, actions
 * with no visible jump, demergers awaiting confirmation, descriptions with no Action Interpretation and
 * interpretations rejected for shape. IDs depend only on what the item is about
 * (symbol and date, or description text), so they survive rebuilds.
 */
export async function review(db: Db, opts: ReviewOptions): Promise<ReviewItem[]> {
  const breaks = await db.query<{
    security_id: string;
    symbol: string;
    trade_date: string;
    prev_trade_date: string;
    gap_days: number;
    prev_close: string;
    open: string;
    close: string;
    open_change: string;
    close_change: string;
  }>(
    `SELECT security_id, symbol, trade_date::text, prev_trade_date::text,
            trade_date - prev_trade_date AS gap_days, prev_close::text, open::text, close::text,
            open_change::text, close_change::text
     FROM adjusted.suspected_break ORDER BY symbol, trade_date`,
  );
  const noJump = await db.query<{
    security_id: string;
    symbol: string;
    ex_date: string;
    factor: string;
    prev_close: string;
    open: string;
    close: string;
  }>(
    `SELECT security_id, symbol, ex_date::text, factor::text, prev_close::text, open::text, close::text
     FROM adjusted.action_without_jump ORDER BY symbol, ex_date`,
  );

  const barsAround = barsAroundFrom(db);
  const decisions = await loadDecisions(opts.reviewDir);
  const plan = await planAdjustments(
    opts.referenceDir,
    opts.startDate,
    decisions,
    await loadSecurities(db),
    barsAround,
  );

  const items: ReviewItem[] = [];
  for (const b of breaks.rows) {
    const { kind, summary, hints } = breakWording(b.symbol, b.trade_date, b.prev_trade_date, b.gap_days);
    items.push({
      id: `break:${b.symbol}:${b.trade_date}`,
      kind,
      summary,
      detail: [
        `Adjusted close ${Number(b.prev_close).toFixed(2)} on ${b.prev_trade_date}, ` +
          `open ${Number(b.open).toFixed(2)} (${percent(b.open_change)}), ` +
          `close ${Number(b.close).toFixed(2)} (${percent(b.close_change)})`,
        ...hints,
        ...splitHints(b.symbol, b.trade_date, Number(b.prev_close), Number(b.open)),
        ...(await exDateHints(barsAround, plan, b.security_id, b.prev_trade_date, b.trade_date)),
      ],
      symbol: b.symbol,
      date: b.trade_date,
      prices: await pricesAround(db, b.security_id, b.trade_date),
    });
  }
  for (const a of noJump.rows) {
    const rights = plan.rightsIssues.filter((r) => r.securityId === a.security_id && r.exDate === a.ex_date);
    items.push({
      id: `no-jump:${a.symbol}:${a.ex_date}`,
      kind: "action_without_jump",
      summary: `${a.symbol} Corporate Action going ex on ${a.ex_date} has no visible jump`,
      detail: [
        `Factor ${Number(a.factor)}; close before ${Number(a.prev_close).toFixed(2)}, ` +
          `open ${Number(a.open).toFixed(2)}, close ${Number(a.close).toFixed(2)} (unadjusted)`,
        ...(await Promise.all(rights.map((r) => rightsHints(barsAround, plan, r)))).flat(),
      ],
      symbol: a.symbol,
      date: a.ex_date,
      prices: await pricesAround(db, a.security_id, a.ex_date),
    });
  }
  items.push(
    ...(await demergerItems(db, plan)),
    ...(await renameItems(db, opts.referenceDir, decisions)),
    ...interpretationItems(plan),
  );
  return items;
}

/** A Security-day whose Market Cap (Issue Size × our unadjusted close) is not the one NSE printed. */
export interface MarketCapMismatch {
  symbol: string;
  tradeDate: string;
  issueSize: string;
  /** Our unadjusted close for the day. */
  close: string;
  /** Issue Size × close. */
  marketCap: string;
  /** The `Market Cap(Rs.)` in the Market Cap File. */
  fileMarketCap: string;
  /** (marketCap - fileMarketCap) / fileMarketCap. */
  difference: string;
}

/** The share of the file's Market Cap beyond which our Market Cap counts as different. */
export const MARKET_CAP_TOLERANCE = 0.005;

/**
 * Every Security-day where our Market Cap differs from the Market Cap File's by more than the
 * tolerance (0.5%). Informational: no Review Decision is needed, and none is ever recorded.
 */
export async function marketCapMismatches(db: Db): Promise<MarketCapMismatch[]> {
  const { rows } = await db.query<MarketCapMismatch>(
    `SELECT b.symbol, b.trade_date::text AS "tradeDate", i.issue_size::text AS "issueSize", b.close::text AS close,
            (i.issue_size * b.close)::text AS "marketCap", i.file_market_cap::text AS "fileMarketCap",
            ((i.issue_size * b.close - i.file_market_cap) / i.file_market_cap)::text AS difference
     FROM core.issue_size i
     JOIN core.daily_bar b USING (security_id, trade_date)
     WHERE i.file_market_cap > 0
       AND abs(i.issue_size * b.close - i.file_market_cap) / i.file_market_cap > $1
     ORDER BY b.trade_date, b.symbol`,
    [MARKET_CAP_TOLERANCE],
  );
  return rows;
}

/** A backfill's worth of mismatches would bury the open items, so only this many are printed. */
export const MARKET_CAP_LINES = 20;

/** The lines `yarn review` prints for Market Cap mismatches: a section of its own, apart from the open items. */
export function formatMarketCapMismatches(mismatches: MarketCapMismatch[]): string[] {
  if (mismatches.length === 0) return [];
  const rs = (v: string) => Number(v).toExponential(4);
  const truncated = mismatches.length > MARKET_CAP_LINES;
  const shown = truncated
    ? [...mismatches].sort((a, b) => Math.abs(Number(b.difference)) - Math.abs(Number(a.difference))).slice(0, MARKET_CAP_LINES)
    : mismatches;
  return [
    `\nMarket Cap differs from the Market Cap File by more than ${MARKET_CAP_TOLERANCE * 100}% (informational, no decision needed): ${mismatches.length} Security-day(s)` +
      (truncated ? `, worst ${MARKET_CAP_LINES} shown` : ""),
    ...shown.map((m) => {
      const pct = (Number(m.difference) * 100).toFixed(2);
      return `  ${m.tradeDate} ${m.symbol}: ours ${rs(m.marketCap)} (${m.issueSize} shares × ${Number(m.close).toFixed(2)}), file ${rs(m.fileMarketCap)} (${pct}%)`;
    }),
  ];
}

/** Trading Days that have Daily Bars but no Benchmark close: no PR Archive, or none naming the Benchmark. */
export async function tradingDaysWithoutBenchmark(db: Db): Promise<string[]> {
  const { rows } = await db.query<{ day: string }>(
    `SELECT DISTINCT b.trade_date::text AS day
     FROM core.daily_bar b
     WHERE NOT EXISTS (SELECT 1 FROM core.benchmark_close c WHERE c.trade_date = b.trade_date)
     ORDER BY day`,
  );
  return rows.map((r) => r.day);
}

export function formatDaysWithoutBenchmark(days: string[]): string[] {
  if (days.length === 0) return [];
  return [
    `\nNo Benchmark close (informational, no decision needed): ${days.length} Trading Day(s)`,
    ...days.map((d) => `  ${d}`),
  ];
}

/** Trading Days that have Daily Bars but no price-band lines: no PR Archive, or an empty or missing member. */
export async function tradingDaysWithoutPriceBands(db: Db): Promise<string[]> {
  const { rows } = await db.query<{ day: string }>(
    `SELECT DISTINCT b.trade_date::text AS day
     FROM core.daily_bar b
     WHERE NOT EXISTS (SELECT 1 FROM staged.price_band_row p WHERE p.trade_date = b.trade_date)
     ORDER BY day`,
  );
  return rows.map((r) => r.day);
}

export function formatDaysWithoutPriceBands(days: string[]): string[] {
  if (days.length === 0) return [];
  return [
    `\nNo price bands, so only unlisted BE Circuit Hits (informational, no decision needed): ${days.length} Trading Day(s)`,
    ...days.map((d) => `  ${d}`),
  ];
}
