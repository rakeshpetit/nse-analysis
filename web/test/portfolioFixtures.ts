import { DatabaseSync } from "node:sqlite";
import { parseTradePrice } from "../app/money";
import type { EntryContent, Trade } from "../app/portfolio";
import type { SaveResult } from "../app/portfolioFile.server";

export function trades(date: string, side: Trade["side"], quantity: number, symbol = "INFY"): EntryContent {
  return {
    kind: "trades",
    date,
    trades: [{ side, securityId: `id_${symbol}`, symbol, quantity, priceTenThousandths: parseTradePrice("100")! }],
    charges: { stt: 10 },
  };
}

export const cash = (date: string, amountPaise: number): EntryContent => ({
  kind: "cash",
  date,
  direction: "added",
  amountPaise,
});

export function idOf(result: SaveResult): number {
  if ("refusal" in result) throw new Error(result.refusal);
  return result.id;
}

/** The file as #0058 first made it, before exports were recorded. */
export function createVersion1File(file: string, contents: EntryContent[]): void {
  const raw = new DatabaseSync(file);
  raw.exec(`
    PRAGMA application_id = ${0x4e534550};
    PRAGMA user_version = 1;
    CREATE TABLE entry_version (
      entry_id INTEGER NOT NULL,
      version INTEGER NOT NULL,
      recorded_at TEXT NOT NULL,
      content TEXT CHECK (json_valid(content)),
      PRIMARY KEY (entry_id, version)
    ) STRICT;
  `);
  const insert = raw.prepare("INSERT INTO entry_version VALUES (?, 1, '2026-12-31T10:00:00.000Z', ?)");
  contents.forEach((content, i) => insert.run(i + 1, JSON.stringify(content)));
  raw.close();
}
