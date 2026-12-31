import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { workOutPortfolio } from "../app/portfolio";
import { createPortfolioFile, openPortfolioFile, type PortfolioFile } from "../app/portfolioFile.server";
import { cash, createVersion1File, demerger, idOf, shareChange, trades } from "./portfolioFixtures";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "nse-portfolio-test-"));
  file = path.join(dir, "portfolio.sqlite");
});
afterEach(() => rmSync(dir, { recursive: true }));

const heldIn = (portfolio: PortfolioFile) =>
  workOutPortfolio(portfolio.entries().map((e) => e.content)).held.map((h) => [h.symbol, h.quantity]);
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
      refusal: "8 INFY sold on 5 Dec 2026, but only 5 held. If a split or bonus gave you more, record that first",
    });
    expect(heldIn(portfolio)).toEqual([["INFY", 10]]);
  });

  it("works everything after a back-dated entry out again", () => {
    portfolio.add(trades("2026-12-01", "buy", 5));
    portfolio.add(trades("2026-12-10", "sell", 5));

    // The five sold on the 10th would no longer be there.
    expect(portfolio.add(trades("2026-12-05", "sell", 1))).toEqual({
      refusal: "5 INFY sold on 10 Dec 2026, but only 4 held. If a split or bonus gave you more, record that first",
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

describe("Corporate Actions", () => {
  let portfolio: PortfolioFile;
  beforeEach(() => {
    createPortfolioFile(file);
    portfolio = openPortfolioFile(file)!;
    portfolio.add(trades("2026-12-01", "buy", 100));
  });
  afterEach(() => portfolio.close());

  it("let the shares they gave be sold", () => {
    portfolio.add(shareChange("2026-12-10", "bonus", 100, 200));

    expect(portfolio.add(trades("2026-12-10", "sell", 200))).toHaveProperty("id");
  });

  it("are refused when nothing was held before the ex-date, or when recorded already", () => {
    expect(portfolio.add(shareChange("2026-12-01", "bonus", 100, 200))).toEqual({
      refusal: "No INFY were held before 1 Dec 2026, the ex-date of its bonus",
    });
    portfolio.add(shareChange("2026-12-10", "bonus", 100, 200));
    expect(portfolio.add(shareChange("2026-12-10", "bonus", 200, 400))).toEqual({
      refusal: "The bonus of INFY on 10 Dec 2026 is already recorded",
    });
  });

  it("are refused when several demergers would move the whole cost", () => {
    portfolio.add(demerger("2026-12-10", "INFY", { symbol: "NEWCO", quantity: 5, costMovedPct: 60 }));

    expect(portfolio.add(demerger("2026-12-10", "INFY", { symbol: "OTHERCO", quantity: 5, costMovedPct: 40 }))).toEqual({
      refusal: "The demergers of INFY on 10 Dec 2026 would leave it no cost: they must move less than 100% together",
    });
  });

  it("keep the purchase they rest on from being deleted", () => {
    portfolio.add(demerger("2026-12-10", "INFY", { symbol: "NEWCO", quantity: 5, costMovedPct: 10 }));

    expect(portfolio.delete(1)).toEqual({ refusal: "No INFY were held before 10 Dec 2026, the ex-date of its demerger" });
  });
});

const EXPORTED_AT = new Date("2026-12-31T18:30:00.000Z");

describe("a file from an older schema version", () => {
  it("is upgraded when opened, with its entries", () => {
    createVersion1File(file, [cash("2026-12-01", 100)]);
    {
      using portfolio = openPortfolioFile(file)!;
      expect(portfolio.exportState()).toEqual({ lastExportedAt: null, hasUnexportedChanges: true });
      portfolio.recordExport(EXPORTED_AT, portfolio.exportCopy(EXPORTED_AT).entryVersionCount);
    }

    using reopened = openPortfolioFile(file)!;
    expect(reopened.entries()).toEqual([{ id: 1, content: cash("2026-12-01", 100) }]);
    expect(reopened.exportState().hasUnexportedChanges).toBe(false);
  });
});

describe("exporting", () => {
  let portfolio: PortfolioFile;
  beforeEach(() => {
    createPortfolioFile(file);
    portfolio = openPortfolioFile(file)!;
  });
  afterEach(() => portfolio.close());

  it("gives a complete copy, with the entry just made and every earlier version", () => {
    const edited = idOf(portfolio.add(trades("2026-12-01", "buy", 5)));
    portfolio.edit(edited, trades("2026-12-01", "buy", 6));
    const deleted = idOf(portfolio.add(cash("2026-12-02", 100)));
    portfolio.delete(deleted);
    portfolio.add(cash("2026-12-03", 200));

    const copyFile = path.join(dir, "copy.sqlite");
    writeFileSync(copyFile, portfolio.exportCopy(EXPORTED_AT).bytes);

    using copy = openPortfolioFile(copyFile)!;
    expect(copy.entries()).toEqual(portfolio.entries());
    expect(copy.entries()).toHaveLength(2);
    for (const id of [edited, deleted]) expect(copy.versions(id)).toEqual(portfolio.versions(id));
    expect(copy.exportState()).toEqual({ lastExportedAt: EXPORTED_AT.toISOString(), hasUnexportedChanges: false });
  });

  it("is only called for once there is something to lose", () => {
    expect(portfolio.exportState()).toEqual({ lastExportedAt: null, hasUnexportedChanges: false });
  });

  it("is called for again after each addition, edit and deletion", () => {
    let id = 0;
    const changes = [
      () => (id = idOf(portfolio.add(cash("2026-12-01", 100)))),
      () => portfolio.edit(id, cash("2026-12-01", 200)),
      () => portfolio.delete(id),
    ];
    for (const change of changes) {
      change();
      expect(portfolio.exportState().hasUnexportedChanges).toBe(true);
      portfolio.recordExport(EXPORTED_AT, portfolio.exportCopy(EXPORTED_AT).entryVersionCount);
      expect(portfolio.exportState()).toEqual({
        lastExportedAt: EXPORTED_AT.toISOString(),
        hasUnexportedChanges: false,
      });
    }
  });

  it("still counts as not exported when only the copy was made, or an entry came after it", () => {
    portfolio.add(cash("2026-12-01", 100));
    const { entryVersionCount } = portfolio.exportCopy(EXPORTED_AT);
    expect(portfolio.exportState()).toEqual({ lastExportedAt: null, hasUnexportedChanges: true });

    portfolio.add(cash("2026-12-02", 100));
    portfolio.recordExport(EXPORTED_AT, entryVersionCount);
    expect(portfolio.exportState().hasUnexportedChanges).toBe(true);
  });

  it("can't be recorded for more than the file holds", () => {
    expect(() => portfolio.recordExport(EXPORTED_AT, 5)).toThrow();
  });
});
