import path from "node:path";
import { parse } from "csv-parse/sync";
import type pg from "pg";
import { CORPORATE_ACTION_TYPES, decimal, fraction, readIfExists, type CorporateActionType, type Fraction } from "./adjustments";
import type { Securities } from "./securities";

/** Where a person's rulings live, relative to the review directory. Git-tracked, never written by the pipeline. */
export const DECISIONS_FILE = "decisions.csv";

const DECISION_COLUMNS = ["decision", "item", "symbol", "date", "factor", "type", "note"];

/** What every Review Decision names: a Security and a date, and the row it came from. */
interface DecisionTarget {
  symbol: string;
  /** ISO date: the day of a jump, or the ex-date of an action. */
  date: string;
  /** Where the row is, for error messages. */
  where: string;
}

/** Drop a Suspected Break that is a genuine price move. */
export interface DismissBreak extends DecisionTarget {
  kind: "dismiss_break";
}

/** Ignore the Corporate Action(s) NSE lists for a Security going ex on a date. */
export interface RejectAction extends DecisionTarget {
  kind: "reject_action";
}

/** Apply a Corporate Action NSE's list lacks: prices before `date` are divided by `factor`. */
export interface AddAction extends DecisionTarget {
  kind: "add_action";
  factor: Fraction;
  type: CorporateActionType;
  note: string;
}

/**
 * Apply a demerger NSE lists with no ratio, going ex on `date`. Without `factor` the
 * estimate (previous close ÷ ex-date open) is accepted; with one, that factor is used.
 */
export interface ConfirmDemerger extends DecisionTarget {
  kind: "confirm_demerger";
  factor?: Fraction;
}

/** NSE gave `symbol` to another company: its bars from `date` on are a new Security. */
export interface SymbolReused extends DecisionTarget {
  kind: "symbol_reused";
}

/** `oldSymbol` became `symbol` on `date`, which NSE's symbol change list lacks. */
export interface SymbolRenamed extends DecisionTarget {
  kind: "symbol_renamed";
  oldSymbol: string;
}

/** `oldSymbol` and `symbol` look like one company, but their prices must not be joined. */
export interface RejectRename extends DecisionTarget {
  kind: "reject_rename";
  oldSymbol: string;
}

/** A Review Decision: a human ruling on a flagged case (ADR 0001). */
export type Decision = DismissBreak | RejectAction | AddAction | ConfirmDemerger | SymbolReused | SymbolRenamed | RejectRename;

/** `review/decisions.csv`. A missing file means nothing has been decided. */
export async function loadDecisions(reviewDir: string | undefined): Promise<Decision[]> {
  if (reviewDir === undefined) return [];
  const file = path.join(reviewDir, DECISIONS_FILE);
  const text = await readIfExists(file);
  if (text === undefined) return [];
  const records: Record<string, string>[] = parse(text, { columns: true, skip_empty_lines: true, trim: true });
  const decided = new Map<string, string>();
  return records.map((r, i) => {
    const where = `${file} row ${i + 2}`;
    const decision = parseRow(r, where);
    const key = `${decision.kind}|${decision.symbol}|${decision.date}`;
    const earlier = decided.get(key);
    if (earlier !== undefined) throw new Error(`${where}: ${decision.symbol} on ${decision.date} is already decided on ${earlier}`);
    decided.set(key, `row ${i + 2}`);
    return decision;
  });
}

function parseRow(r: Record<string, string>, where: string): Decision {
  for (const c of DECISION_COLUMNS) if (!(c in r)) throw new Error(`${where}: missing column "${c}"`);
  if (r.type !== "" && r.decision !== "add_action") throw new Error(`${where}: only add_action takes a type`);
  switch (r.decision) {
    case "dismiss_break":
      return { kind: "dismiss_break", ...target(r, where, "break"), where };
    case "reject_action":
      return { kind: "reject_action", ...target(r, where, "no-jump"), where };
    case "add_action": {
      const factor = factorOf(r.factor!, where);
      return { kind: "add_action", ...target(r, where, "break"), factor, type: typeOf(r.type!, factor, where), note: r.note!, where };
    }
    case "confirm_demerger":
      return {
        kind: "confirm_demerger",
        ...target(r, where, "demerger"),
        ...(r.factor !== "" && { factor: factorOf(r.factor!, where) }),
        where,
      };
    case "symbol_reused":
      return { kind: "symbol_reused", ...target(r, where, "break"), where };
    case "symbol_renamed":
      return { kind: "symbol_renamed", ...renameTarget(r, where), where };
    case "reject_rename":
      return { kind: "reject_rename", ...renameTarget(r, where), where };
    default:
      throw new Error(
        `${where}: unknown decision "${r.decision}" (expected add_action, reject_action, dismiss_break, confirm_demerger, ` +
          `symbol_reused, symbol_renamed or reject_rename)`,
      );
  }
}

/** The Adjustment Factor of an added action: a positive number such as "2" or "0.1", or a ratio "a/b", not 1. */
function factorOf(text: string, where: string): Fraction {
  const parts = text.split("/");
  try {
    if (parts.length > 2) throw new Error();
    const [top, bottom] = parts.map((p) => decimal(p, "factor"));
    const factor = bottom ? fraction(top!.num * bottom.den, top!.den * bottom.num) : top!;
    if (factor.num === factor.den) throw new Error("a factor of 1 changes nothing");
    return factor;
  } catch (err) {
    const why = err instanceof Error && err.message ? err.message : `factor must be a positive number or a/b, got "${text}"`;
    throw new Error(`${where}: ${why}`);
  }
}

function typeOf(text: string, factor: Fraction, where: string): CorporateActionType {
  const type = CORPORATE_ACTION_TYPES.find((t) => t === text);
  if (!type) throw new Error(`${where}: type must be one of ${CORPORATE_ACTION_TYPES.join(", ")}, got "${text}"`);
  if ((type === "split" || type === "bonus") && factor.num < factor.den) {
    throw new Error(`${where}: a ${type} needs a factor above 1`);
  }
  if (type === "consolidation" && factor.num > factor.den) {
    throw new Error(`${where}: a consolidation needs a factor below 1`);
  }
  return type;
}

/** An ISO date that exists on the calendar. */
function isIsoDate(text: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(`${text}T00:00:00Z`).toISOString().startsWith(text);
}

/**
 * The Security and date a row is about: either a review item ID of the kind the
 * decision rules on, or the symbol and date named directly (not both).
 */
function target(r: Record<string, string>, where: string, itemKind: "break" | "no-jump" | "demerger"): { symbol: string; date: string } {
  const [item, symbol, date] = [r.item!, r.symbol!, r.date!];
  let found: { symbol: string; date: string };
  if (item !== "") {
    if (symbol !== "" || date !== "") throw new Error(`${where}: give either item or symbol and date, not both`);
    const m = /^([a-z-]+):([^:]+):(.+)$/.exec(item);
    if (!m || m[1] !== itemKind) {
      throw new Error(`${where}: ${r.decision} needs a "${itemKind}:SYMBOL:DATE" item ID, got "${item}"`);
    }
    found = { symbol: m[2]!, date: m[3]! };
  } else {
    if (symbol === "" || date === "") throw new Error(`${where}: give an item ID, or both symbol and date`);
    found = { symbol, date };
  }
  if (!isIsoDate(found.date)) throw new Error(`${where}: date must be YYYY-MM-DD, got "${found.date}"`);
  return found;
}

/** The two symbols and the new one's first day, which only a review item ID can name. */
function renameTarget(r: Record<string, string>, where: string): { oldSymbol: string; symbol: string; date: string } {
  const m = /^rename:([^:]+):([^:]+):([^:]+)$/.exec(r.item!);
  if (!m || r.symbol !== "" || r.date !== "") {
    throw new Error(`${where}: ${r.decision} needs a "rename:OLD:NEW:DATE" item ID and no symbol or date, got "${r.item}"`);
  }
  const [, oldSymbol, symbol, date] = m;
  if (!isIsoDate(date!)) throw new Error(`${where}: date must be YYYY-MM-DD, got "${date}"`);
  return { oldSymbol: oldSymbol!, symbol: symbol!, date: date! };
}

/**
 * Removes the dismissed Suspected Breaks from the review leads. Prices are not
 * touched: a dismissal says the jump is a genuine price move. A dismissal with no
 * break to match is stale or mistyped, so it is an error.
 */
export async function dismissBreaks(client: pg.PoolClient, dismissals: DismissBreak[], securities: Securities): Promise<void> {
  for (const d of dismissals) {
    const { rowCount } = await client.query("DELETE FROM adjusted.suspected_break WHERE security_id = $1 AND trade_date = $2", [
      securities.at(d.symbol, d.date),
      d.date,
    ]);
    if (rowCount === 0) throw new Error(`${d.where}: no Suspected Break for ${d.symbol} on ${d.date} to dismiss`);
  }
}

/** Whether there are Daily Bars both before `date` and on or after it. */
async function hasBarsOnBothSides(
  client: pg.PoolClient,
  column: "security_id" | "symbol",
  value: string | undefined,
  date: string,
): Promise<boolean> {
  const { rows } = await client.query<{ both: boolean }>(
    `SELECT coalesce(bool_or(trade_date < $2::date) AND bool_or(trade_date >= $2::date), false) AS both
     FROM core.daily_bar WHERE ${column} = $1`,
    [value, date],
  );
  return rows[0]!.both;
}

/**
 * An added action only changes anything if the Security has a bar before its
 * ex-date and one on or after it. Anything else is a typo (symbol or date), not a ruling.
 */
export async function assertAddedActionsApply(
  client: pg.PoolClient,
  additions: AddAction[],
  securities: Securities,
): Promise<void> {
  for (const a of additions) {
    if (!(await hasBarsOnBothSides(client, "security_id", securities.at(a.symbol, a.date), a.date))) {
      throw new Error(`${a.where}: ${a.symbol} has no Daily Bars on both sides of ${a.date}, so an action going ex then has no effect`);
    }
  }
}

/** A reused symbol needs bars for the old company before the date and for the new one from it. */
export async function assertSymbolReusesApply(client: pg.PoolClient, reuses: SymbolReused[]): Promise<void> {
  for (const r of reuses) {
    if (!(await hasBarsOnBothSides(client, "symbol", r.symbol, r.date))) {
      throw new Error(`${r.where}: ${r.symbol} has no Daily Bars on both sides of ${r.date}, so there are no two companies to tell apart`);
    }
  }
}

/** A rename needs the old symbol to have traded before the date, and the new one on it. */
export async function assertRenamesApply(client: pg.PoolClient, renames: (SymbolRenamed | RejectRename)[]): Promise<void> {
  for (const r of renames) {
    const { rows } = await client.query<{ applies: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM core.daily_bar WHERE symbol = $1 AND trade_date < $3)
          AND EXISTS (SELECT 1 FROM core.daily_bar WHERE symbol = $2 AND trade_date = $3) AS applies`,
      [r.oldSymbol, r.symbol, r.date],
    );
    if (!rows[0]!.applies) {
      throw new Error(`${r.where}: needs a Daily Bar of ${r.oldSymbol} before ${r.date} and one of ${r.symbol} on that day`);
    }
  }
}
