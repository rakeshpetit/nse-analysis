import type { Db } from "./db";
import { loadCompanies } from "./securities";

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

/** The issuer and "01" for an equity share, from an ISIN such as INE754A01014. A capital change alters only what follows. */
const companyShare = (isin: string) => /^(INE.{4}01)/.exec(isin)?.[1];

/**
 * Pairs where one Security's bars end before another's begin and both ISINs name the same
 * company. Only neighbours in time are paired, so three symbols in a row give two pairs.
 */
export async function probableRenames(db: Db, referenceDir: string): Promise<ProbableRename[]> {
  const companies = await loadCompanies(referenceDir);
  const isinsOf = (symbol: string) => [...(companies.get(symbol)?.isins ?? [])];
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
    for (const isin of [...isinsOf(s.first_symbol), ...isinsOf(s.last_symbol)]) {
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
        oldIsins: isinsOf(earlier.last_symbol),
        newIsins: isinsOf(later.first_symbol),
      });
    }
  }
  return [...found.values()].sort((a, b) => (a.firstDate < b.firstDate ? -1 : a.firstDate > b.firstDate ? 1 : 0));
}
