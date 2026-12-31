import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EntryContent } from "../app/portfolio";
import { createPortfolioFile, openPortfolioFile } from "../app/portfolioFile.server";
import { checkImport, describePortfolio, importPortfolio, type ReadableImport } from "../app/portfolioImport.server";
import { cash, createVersion1File, idOf, trades } from "./portfolioFixtures";

const failing = vi.hoisted(() => ({ renameTo: null as string | null }));
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  const renameSync: typeof fs.renameSync = (from, to) => {
    if (to === failing.renameTo) throw new Error("rename failed");
    fs.renameSync(from, to);
  };
  return { ...fs, renameSync };
});

const NOW = new Date(2026, 11, 31, 18, 30);
const SET_ASIDE = "portfolio-replaced-2026-12-31-1830.sqlite";

let dir: string;
let file: string;
let otherDir: string;
let otherFile: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "nse-portfolio-test-"));
  file = path.join(dir, "portfolio.sqlite");
  otherDir = mkdtempSync(path.join(tmpdir(), "nse-portfolio-test-"));
  otherFile = path.join(otherDir, "other.sqlite");
});
afterEach(() => {
  failing.renameTo = null;
  chmodSync(dir, 0o700);
  rmSync(dir, { recursive: true });
  rmSync(otherDir, { recursive: true });
});

function createWith(target: string, ...contents: Parameters<typeof cash>[]): void {
  createPortfolioFile(target);
  using portfolio = openPortfolioFile(target)!;
  for (const args of contents) portfolio.add(cash(...args));
}
function exported(target: string) {
  using portfolio = openPortfolioFile(target)!;
  return portfolio.exportCopy(NOW).bytes;
}
function readable(bytes: Uint8Array): ReadableImport {
  const checked = checkImport(bytes);
  if ("refusal" in checked) throw new Error(checked.refusal);
  return checked;
}
function entriesOf(target: string) {
  using portfolio = openPortfolioFile(target)!;
  return portfolio.entries().map((e) => e.content);
}

describe("importing an exported file", () => {
  it("gives the same entries and earlier versions", () => {
    createPortfolioFile(otherFile);
    using original = openPortfolioFile(otherFile)!;
    const edited = idOf(original.add(trades("2026-12-01", "buy", 5)));
    original.edit(edited, trades("2026-12-01", "buy", 6));
    const deleted = idOf(original.add(cash("2026-12-02", 100)));
    original.delete(deleted);

    createWith(file, ["2026-11-01", 1]);
    importPortfolio(file, readable(original.exportCopy(NOW).bytes), NOW);

    using imported = openPortfolioFile(file)!;
    expect(imported.entries()).toEqual(original.entries());
    for (const id of [edited, deleted]) expect(imported.versions(id)).toEqual(original.versions(id));
    expect(imported.exportState()).toEqual({ lastExportedAt: NOW.toISOString(), hasUnexportedChanges: false });
  });

  it("says first how many entries it holds and the date of the latest", () => {
    createWith(otherFile, ["2026-12-09", 100], ["2026-12-01", 100]);

    expect(readable(exported(otherFile)).summary).toEqual({ entryCount: 2, latestDate: "2026-12-09" });
  });

  it("sets the replaced file aside under a dated name, and leaves nothing else", () => {
    createWith(file, ["2026-11-01", 1]);
    createWith(otherFile, ["2026-12-01", 2]);

    expect(importPortfolio(file, readable(exported(otherFile)), NOW)).toEqual({ setAside: path.join(dir, SET_ASIDE) });

    expect(readdirSync(dir).sort()).toEqual([SET_ASIDE, "portfolio.sqlite"].sort());
    expect(entriesOf(path.join(dir, SET_ASIDE))).toEqual([cash("2026-11-01", 1)]);
    expect(entriesOf(file)).toEqual([cash("2026-12-01", 2)]);
  });

  it("never replaces a file set aside in the same minute", () => {
    createWith(file, ["2026-11-01", 1]);
    createWith(otherFile, ["2026-12-01", 2]);
    const incoming = readable(exported(otherFile));

    importPortfolio(file, incoming, NOW);
    const second = importPortfolio(file, incoming, NOW);

    expect(second.setAside).not.toBe(path.join(dir, SET_ASIDE));
    expect(entriesOf(second.setAside!)).toEqual([cash("2026-12-01", 2)]);
    expect(entriesOf(path.join(dir, SET_ASIDE))).toEqual([cash("2026-11-01", 1)]);
  });

  it("works where there is no Portfolio yet", () => {
    createWith(otherFile, ["2026-12-01", 2]);
    const target = path.join(dir, "portfolio", "portfolio.sqlite");

    expect(importPortfolio(target, readable(exported(otherFile)), NOW)).toEqual({ setAside: null });
    expect(entriesOf(target)).toEqual([cash("2026-12-01", 2)]);
  });

  it("upgrades a file with an older schema version", () => {
    createVersion1File(otherFile, [cash("2026-12-01", 2)]);

    importPortfolio(file, readable(readFileSync(otherFile)), NOW);

    expect(entriesOf(file)).toEqual([cash("2026-12-01", 2)]);
    const raw = new DatabaseSync(file);
    expect(raw.prepare("PRAGMA user_version").get()).toEqual({ user_version: 2 });
    raw.close();
  });

  it("keeps everything in one file after importing one left in WAL mode", () => {
    createWith(otherFile, ["2026-12-01", 2]);
    const raw = new DatabaseSync(otherFile);
    raw.exec("PRAGMA journal_mode = WAL");
    raw.close();

    importPortfolio(file, readable(readFileSync(otherFile)), NOW);
    using portfolio = openPortfolioFile(file)!;
    portfolio.add(cash("2026-12-02", 3));

    expect(readdirSync(dir)).toEqual(["portfolio.sqlite"]);
  });
});

describe("a file that can't be imported", () => {
  const refusalOf = (bytes: Uint8Array) => {
    const checked = checkImport(bytes);
    return "refusal" in checked ? checked.refusal : null;
  };

  it("is refused when it isn't a Portfolio", () => {
    const raw = new DatabaseSync(otherFile);
    raw.exec("CREATE TABLE entry_version (entry_id INTEGER)");
    raw.close();

    for (const bytes of [new Uint8Array(), Buffer.from("Date,What\n".repeat(100)), readFileSync(otherFile)]) {
      expect(refusalOf(bytes)).toMatch(/not a Portfolio file/);
    }
  });

  it("is refused when it has a newer schema version", () => {
    createWith(otherFile);
    const raw = new DatabaseSync(otherFile);
    raw.exec("PRAGMA user_version = 99");
    raw.close();

    expect(refusalOf(readFileSync(otherFile))).toMatch(/newer version/);
  });

  it("is refused when it is damaged", () => {
    createWith(otherFile, ...Array.from({ length: 200 }, (_, i): [string, number] => ["2026-12-01", i + 1]));
    const whole = readFileSync(otherFile);
    const overwritten = Buffer.from(whole);
    overwritten.fill(0xff, 4096, 12_288);

    for (const bytes of [whole.subarray(0, whole.length - 5000), whole.subarray(0, 5000), overwritten]) {
      expect(refusalOf(bytes)).toMatch(/damaged/);
    }
  });

  it.each(["entry_version", "export"])("is refused when its %s table is missing", (table) => {
    createWith(otherFile);
    const raw = new DatabaseSync(otherFile);
    raw.exec(`DROP TABLE ${table}`);
    raw.close();

    expect(refusalOf(readFileSync(otherFile))).toMatch(/damaged/);
  });

  it.each([
    ["nothing", {}],
    ["an unknown kind", { kind: "x", date: "2026-12-01" }],
    ["an amount that is text", { ...cash("2026-12-01", 5), amountPaise: "5" }],
    ["no trades", { kind: "trades", date: "2026-12-01", charges: {} }],
    ["an impossible date", cash("2026-13-01", 5)],
    ["a sale of shares never held", trades("2026-12-01", "sell", 5)],
  ])("is refused when an entry holds %s", (_, content) => {
    createVersion1File(otherFile, [content as EntryContent]);

    expect(refusalOf(readFileSync(otherFile))).toMatch(/entries that make no sense/);
  });
});

describe("the file in use", () => {
  it("stays in use when the import fails part way", () => {
    createWith(file, ["2026-11-01", 1]);
    createWith(otherFile, ["2026-12-01", 2]);
    const incoming = readable(exported(otherFile));
    const before = readFileSync(file);

    chmodSync(dir, 0o500);
    expect(() => importPortfolio(file, incoming, NOW)).toThrow(/EACCES/);
    chmodSync(dir, 0o700);

    expect(readdirSync(dir)).toEqual(["portfolio.sqlite"]);
    expect(readFileSync(file).equals(before)).toBe(true);
  });

  it("stays in use when the last step fails", () => {
    createWith(file, ["2026-11-01", 1]);
    createWith(otherFile, ["2026-12-01", 2]);
    failing.renameTo = file;

    expect(() => importPortfolio(file, readable(exported(otherFile)), NOW)).toThrow("rename failed");

    expect(readdirSync(dir)).toEqual(["portfolio.sqlite"]);
    expect(entriesOf(file)).toEqual([cash("2026-11-01", 1)]);
  });

  it("can be replaced when it is damaged", () => {
    writeFileSync(file, "not a database, though it is where the Portfolio should be");
    createWith(otherFile, ["2026-12-01", 2]);

    expect(describePortfolio(file)).toBe("unreadable");
    const { setAside } = importPortfolio(file, readable(exported(otherFile)), NOW);

    expect(entriesOf(file)).toEqual([cash("2026-12-01", 2)]);
    expect(readFileSync(setAside!, "utf8")).toMatch(/^not a database/);
  });

  it("doesn't leave its own journal beside the new file", () => {
    writeFileSync(`${file}-wal`, "left from a file that has gone");
    createWith(otherFile, ["2026-12-01", 2]);

    importPortfolio(file, readable(exported(otherFile)), NOW);

    expect(readdirSync(dir).sort()).toEqual([`${SET_ASIDE}-wal`, "portfolio.sqlite"].sort());
    expect(entriesOf(file)).toEqual([cash("2026-12-01", 2)]);
  });

  it("refuses an entry from a page that opened it before the import", () => {
    createWith(file, ["2026-11-01", 1]);
    createWith(otherFile, ["2026-12-01", 2]);
    using opened = openPortfolioFile(file)!;

    importPortfolio(file, readable(exported(otherFile)), NOW);

    expect(opened.add(cash("2026-12-05", 3))).toHaveProperty("refusal");
    expect(entriesOf(file)).toEqual([cash("2026-12-01", 2)]);
  });

  it("is described by its entries, or as missing", () => {
    expect(describePortfolio(file)).toBeNull();
    createWith(file);
    expect(describePortfolio(file)).toEqual({ entryCount: 0, latestDate: null });
  });
});
