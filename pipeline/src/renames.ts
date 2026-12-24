import path from "node:path";
import { parse } from "csv-parse/sync";
import { readIfExists } from "./adjustments";
import type { Db } from "./db";
import { loadEquityIsins } from "./securities";

/** Two Securities that are probably one company whose symbol change NSE's list lacks. */
export interface ProbableRename {
  oldSecurityId: string;
  newSecurityId: string;
  oldSymbol: string;
  newSymbol: string;
  /** ISO date of the old symbol's last Daily Bar. */
  lastDate: string;
  /** ISO date of the new symbol's first Daily Bar. */
  firstDate: string;
  lastClose: string;
  firstOpen: string;
  oldIsins: string[];
  newIsins: string[];
}

const ISINS_FILE = "symbol-isins.csv";

/** The issuer and "01" for an equity share, from an ISIN such as INE754A01014. A capital change alters only what follows. */
const companyShare = (isin: string) => /^(INE.{4}01)/.exec(isin)?.[1];

/** Every ISIN known for each symbol: the committed file for symbols that are gone, the newest Equity List for the rest. */
async function loadIsins(referenceDir: string): Promise<Map<string, Set<string>>> {
  const text = (await readIfExists(path.join(referenceDir, ISINS_FILE))) ?? "";
  const kept: { symbol: string; isin: string }[] = parse(text, { columns: true, skip_empty_lines: true, trim: true });
  const isins = new Map<string, Set<string>>();
  for (const { symbol, isin } of [...kept, ...(await loadEquityIsins(referenceDir))]) {
    isins.set(symbol, (isins.get(symbol) ?? new Set()).add(isin));
  }
  return isins;
}

/**
 * Pairs where one Security's bars end before another's begin and both ISINs name the same
 * company. Only neighbours in time are paired, so three symbols in a row give two pairs.
 */
export async function probableRenames(db: Db, referenceDir: string): Promise<ProbableRename[]> {
  const isins = await loadIsins(referenceDir);
  const { rows } = await db.query<{
    id: string;
    first_symbol: string;
    last_symbol: string;
    first_date: string;
    last_date: string;
    first_open: string;
    last_close: string;
  }>(
    `WITH span AS (SELECT security_id, min(trade_date) AS first_date, max(trade_date) AS last_date FROM core.daily_bar GROUP BY 1)
     SELECT s.security_id AS id, f.symbol AS first_symbol, l.symbol AS last_symbol,
            s.first_date::text, s.last_date::text, f.open::text AS first_open, l.close::text AS last_close
     FROM span s
     JOIN core.daily_bar f ON f.security_id = s.security_id AND f.trade_date = s.first_date
     JOIN core.daily_bar l ON l.security_id = s.security_id AND l.trade_date = s.last_date
     ORDER BY s.first_date, f.symbol`,
  );
  const byCompany = new Map<string, Set<(typeof rows)[number]>>();
  for (const s of rows) {
    for (const isin of [...(isins.get(s.first_symbol) ?? []), ...(isins.get(s.last_symbol) ?? [])]) {
      const company = companyShare(isin);
      if (company !== undefined) byCompany.set(company, (byCompany.get(company) ?? new Set()).add(s));
    }
  }

  const found = new Map<string, ProbableRename>();
  for (const securities of byCompany.values()) {
    const inTime = [...securities];
    for (const later of inTime) {
      const earlier = inTime.filter((s) => s.last_date < later.first_date).sort((a, b) => (a.last_date < b.last_date ? 1 : -1))[0];
      if (!earlier || inTime.some((s) => s.first_date > earlier.last_date && s.last_date < later.first_date)) continue;
      found.set(`${earlier.id}|${later.id}`, {
        oldSecurityId: earlier.id,
        newSecurityId: later.id,
        oldSymbol: earlier.last_symbol,
        newSymbol: later.first_symbol,
        lastDate: earlier.last_date,
        firstDate: later.first_date,
        lastClose: earlier.last_close,
        firstOpen: later.first_open,
        oldIsins: [...(isins.get(earlier.last_symbol) ?? [])],
        newIsins: [...(isins.get(later.first_symbol) ?? [])],
      });
    }
  }
  return [...found.values()].sort((a, b) => (a.firstDate < b.firstDate ? -1 : a.firstDate > b.firstDate ? 1 : 0));
}
