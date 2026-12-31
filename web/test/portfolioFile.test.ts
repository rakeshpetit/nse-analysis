import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseTradePrice } from "../app/money";
import { workOutPortfolio, type EntryContent, type Trade } from "../app/portfolio";
import { createPortfolioFile, openPortfolioFile, type PortfolioFile } from "../app/portfolioFile.server";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "nse-portfolio-test-"));
  file = path.join(dir, "portfolio.sqlite");
});
afterEach(() => rmSync(dir, { recursive: true }));

function trades(date: string, side: Trade["side"], quantity: number, symbol = "INFY"): EntryContent {
  return {
    kind: "trades",
    date,
    trades: [{ side, securityId: `id_${symbol}`, symbol, quantity, priceTenThousandths: parseTradePrice("100")! }],
    charges: { stt: 10 },
  };
}
const cash = (date: string, amountPaise: number): EntryContent => ({ kind: "cash", date, direction: "added", amountPaise });
const heldIn = (portfolio: PortfolioFile) =>
  workOutPortfolio(portfolio.entries().map((e) => e.content)).held.map((h) => [h.symbol, h.quantity]);
function idOf(result: ReturnType<PortfolioFile["add"]>): number {
  if ("refusal" in result) throw new Error(result.refusal);
  return result.id;
}

describe("opening", () => {
  it("finds nothing at a path with no file, and creates nothing", () => {
    expect(openPortfolioFile(file)).toBeNull();
    expect(openPortfolioFile(path.join(dir, "missing", "portfolio.sqlite"))).toBeNull();
    expect(readdirSync(dir)).toEqual([]);
  });

  it("creates a Portfolio when asked, with its directory", () => {
    const nested = path.join(dir, "portfolio", "portfolio.sqlite");
    createPortfolioFile(nested);

    using portfolio = openPortfolioFile(nested)!;
    expect(portfolio.entries()).toEqual([]);
  });

  it("never creates over a file that is there", () => {
    createPortfolioFile(file);
    {
      using portfolio = openPortfolioFile(file)!;
      portfolio.add(cash("2026-12-01", 100));
    }

    expect(() => createPortfolioFile(file)).toThrow(/EEXIST/);

    using portfolio = openPortfolioFile(file)!;
    expect(portfolio.entries()).toHaveLength(1);
  });

  it("refuses a file that isn't a Portfolio", () => {
    writeFileSync(file, "");
    expect(() => openPortfolioFile(file)).toThrow(/not a Portfolio file/);
    writeFileSync(file, "a text file that is long enough to be read as a database header, but isn't one");
    expect(() => openPortfolioFile(file)).toThrow(/not a/);
  });

  it("refuses a schema version it doesn't know", () => {
    createPortfolioFile(file);
    const raw = new DatabaseSync(file);
    raw.exec("PRAGMA user_version = 99");
    raw.close();

    expect(() => openPortfolioFile(file)).toThrow(/schema version 99/);
  });

  it("keeps everything in the one file", () => {
    createPortfolioFile(file);
    using portfolio = openPortfolioFile(file)!;
    portfolio.add(cash("2026-12-01", 100));

    expect(readdirSync(dir)).toEqual(["portfolio.sqlite"]);
    expect(existsSync(file)).toBe(true);
  });
});

describe("entries", () => {
  let portfolio: PortfolioFile;
  beforeEach(() => {
    createPortfolioFile(file);
    portfolio = openPortfolioFile(file)!;
  });
  afterEach(() => portfolio.close());

  it("gives back what was entered", () => {
    const id = idOf(portfolio.add(trades("2026-12-01", "buy", 10)));

    expect(portfolio.entry(id)?.content).toEqual(trades("2026-12-01", "buy", 10));
    expect(portfolio.entries().map((e) => e.id)).toEqual([id]);
  });

  it("refuses a sale of more shares than were held on its date", () => {
    portfolio.add(trades("2026-12-01", "buy", 5));
    portfolio.add(trades("2026-12-10", "buy", 5));

    expect(portfolio.add(trades("2026-12-05", "sell", 8))).toEqual({
      refusal: "8 INFY sold on 5 Dec 2026, but only 5 held",
    });
    expect(heldIn(portfolio)).toEqual([["INFY", 10]]);
  });

  it("works everything after a back-dated entry out again", () => {
    portfolio.add(trades("2026-12-01", "buy", 5));
    portfolio.add(trades("2026-12-10", "sell", 5));

    // The five sold on the 10th would no longer be there.
    expect(portfolio.add(trades("2026-12-05", "sell", 1))).toEqual({
      refusal: "5 INFY sold on 10 Dec 2026, but only 4 held",
    });
    expect(portfolio.add(trades("2026-11-20", "buy", 3))).toHaveProperty("id");
    expect(heldIn(portfolio)).toEqual([["INFY", 3]]);
  });

  it("saves an entry that takes cash below zero", () => {
    expect(portfolio.add(trades("2026-12-01", "buy", 5))).toHaveProperty("id");
  });

  it("keeps the earlier version of an edited entry", () => {
    const id = idOf(portfolio.add(trades("2026-12-01", "buy", 5)));

    portfolio.edit(id, trades("2026-12-02", "buy", 6));

    expect(heldIn(portfolio)).toEqual([["INFY", 6]]);
    expect(portfolio.versions(id).map((v) => v.content)).toEqual([
      trades("2026-12-01", "buy", 5),
      trades("2026-12-02", "buy", 6),
    ]);
  });

  it("keeps a deleted entry's versions, and doesn't give its number to another", () => {
    const id = idOf(portfolio.add(trades("2026-12-01", "buy", 5)));

    portfolio.delete(id);

    expect(portfolio.entry(id)).toBeNull();
    expect(portfolio.entries()).toEqual([]);
    expect(portfolio.versions(id).map((v) => v.content)).toEqual([trades("2026-12-01", "buy", 5), null]);
    expect(idOf(portfolio.add(cash("2026-12-01", 100)))).not.toBe(id);
  });

  it("refuses an edit or deletion that leaves a later sale without its shares", () => {
    const id = idOf(portfolio.add(trades("2026-12-01", "buy", 5)));
    portfolio.add(trades("2026-12-10", "sell", 5));

    expect(portfolio.edit(id, trades("2026-12-01", "buy", 4))).toHaveProperty("refusal");
    expect(portfolio.edit(id, trades("2026-12-11", "buy", 5))).toHaveProperty("refusal");
    expect(portfolio.delete(id)).toHaveProperty("refusal");
    expect(portfolio.versions(id)).toHaveLength(1);
  });

  it("won't edit or delete an entry that isn't there", () => {
    expect(() => portfolio.edit(7, cash("2026-12-01", 1))).toThrow(/No entry 7/);
    expect(() => portfolio.delete(7)).toThrow(/No entry 7/);
    expect(portfolio.versions(7)).toEqual([]);
  });
});
