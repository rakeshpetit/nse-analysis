import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { build } from "../src/build";
import { START_DATE } from "../src/config";
import { load } from "../src/load";
import { review } from "../src/review";
import { createTestDb, type TestDb } from "./testDb";

const DAYS = ["07-Oct-2024", "08-Oct-2024", "09-Oct-2024", "10-Oct-2024", "11-Oct-2024"];

/** Each symbol's price on the days above; a blank is a day it did not trade. */
const PRICES: Record<string, (number | null)[]> = {
  OLDNAME: [100, 101, null, null, null],
  NEWNAME: [null, null, 102, 103, 104],
  CUTCAP: [10, 10, null, null, null],
  CUTCAPLTD: [null, null, null, 50, 50],
  FIRST: [20, null, null, null, null],
  SECOND: [null, null, 20, null, null],
  THIRD: [null, null, null, null, 20],
  BOTHA: [30, 30, 30, null, null],
  BOTHB: [null, null, 30, 30, 30],
  NOISIN: [40, 40, null, null, null],
  OTHERCO: [null, null, 40, 40, 40],
  FUNDA: [60, 60, null, null, null],
  FUNDB: [null, null, 60, 60, 60],
};

const ISINS = [
  "symbol,isin,name",
  "OLDNAME,INE001A01011,OLDNAME Limited",
  "NEWNAME,INE001A01011,NEWNAME Limited",
  "CUTCAP,INE002A01019,CUTCAP Limited",
  "FIRST,INE003A01017,FIRST Limited",
  "SECOND,INE003A01025,SECOND Limited",
  "THIRD,INE003A01033,THIRD Limited",
  "BOTHA,INE004A01015,BOTHA Limited",
  "BOTHB,INE004A01015,BOTHB Limited",
  "OTHERCO,INE005A01012,OTHERCO Limited",
];

let t: TestDb;
let dir: string;
let referenceDir: string;
let reviewDir: string;

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "nse-renames-"));
  const filesDir = path.join(dir, "files");
  referenceDir = path.join(dir, "reference");
  reviewDir = path.join(dir, "review");
  for (const d of [filesDir, path.join(referenceDir, "equity-list"), reviewDir]) await fs.mkdir(d, { recursive: true });
  const header =
    "SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, LAST_PRICE, CLOSE_PRICE, AVG_PRICE, TTL_TRD_QNTY, TURNOVER_LACS, NO_OF_TRADES, DELIV_QTY, DELIV_PER";
  for (const [i, day] of DAYS.entries()) {
    const rows = Object.entries(PRICES).flatMap(([symbol, prices]) => {
      const p = prices[i];
      return p == null ? [] : [`${symbol}, EQ, ${day}, ${p}, ${p}, ${p}, ${p}, ${p}, ${p}, ${p}, 1000, 1.00, 100, -, -`];
    });
    await fs.writeFile(path.join(filesDir, `${day.replaceAll("-", "").toUpperCase()}.csv`), [header, ...rows].join("\n") + "\n");
  }
  await fs.writeFile(path.join(referenceDir, "past-companies.csv"), ISINS.join("\n") + "\n");
  await fs.writeFile(
    path.join(referenceDir, "equity-list/2024-10-11.csv"),
    "SYMBOL,NAME OF COMPANY, SERIES, ISIN NUMBER\nCUTCAPLTD,Cut Capital Limited,EQ,INE002A01027\n",
  );
  t = await createTestDb();
  await load(t.db, { filesDir, startDate: START_DATE });
});
afterAll(async () => {
  await t.drop();
  await fs.rm(dir, { recursive: true, force: true });
});

async function buildWith(...rows: string[]) {
  await fs.writeFile(path.join(reviewDir, "decisions.csv"), ["decision,item,symbol,date,factor,type,note", ...rows].join("\n") + "\n");
  await build(t.db, { startDate: START_DATE, referenceDir, reviewDir, factorStartDate: "2024-10-01" });
}

const renameItems = async () =>
  (await review(t.db, { startDate: START_DATE, referenceDir, reviewDir })).filter((i) => i.kind === "probable_rename");

const securityOf = async (symbol: string) =>
  (await t.db.query("SELECT DISTINCT security_id FROM core.daily_bar WHERE symbol = $1", [symbol])).rows.map((r) => r.security_id);

const RENAME = "rename:OLDNAME:NEWNAME:2024-10-09";

describe("probable renames", () => {
  beforeEach(() => buildWith());

  it("pairs a shared ISIN, a new ISIN of the same company, and neighbours in a chain, and nothing else", async () => {
    expect((await renameItems()).map((i) => i.id).sort()).toEqual([
      "rename:CUTCAP:CUTCAPLTD:2024-10-10",
      "rename:FIRST:SECOND:2024-10-09",
      RENAME,
      "rename:SECOND:THIRD:2024-10-11",
    ]);
  });

  it("shows the price on both sides and the rows to paste", async () => {
    const item = (await renameItems()).find((i) => i.id === "rename:CUTCAP:CUTCAPLTD:2024-10-10")!;
    const detail = item.detail.join("\n");
    expect(detail).toContain("Close 10.00, then open 50.00 (+400.0%, unadjusted)");
    expect(detail).toContain("INE002A01019, then INE002A01027");
    expect(detail).toContain("symbol_renamed,rename:CUTCAP:CUTCAPLTD:2024-10-10,");
    expect(detail).toContain("reject_rename,rename:CUTCAP:CUTCAPLTD:2024-10-10,");
  });
});

describe("the Universe", () => {
  it("has a company that has left NSE, on the days it traded, and no fund", async () => {
    await buildWith();
    const { rows } = await t.db.query(
      "SELECT symbol, count(*)::int AS days, bool_and(in_universe) AS in_universe FROM adjusted.screen_factor WHERE symbol IN ('BOTHA', 'FUNDA') GROUP BY 1 ORDER BY 1",
    );
    expect(rows).toEqual([
      { symbol: "BOTHA", days: 3, in_universe: true },
      { symbol: "FUNDA", days: 2, in_universe: false },
    ]);
  });
});

describe("symbol_renamed", () => {
  it("makes one Security of the two symbols", async () => {
    await buildWith(`symbol_renamed,${RENAME},,,,,`);
    expect(await securityOf("NEWNAME")).toEqual(await securityOf("OLDNAME"));
    expect((await renameItems()).map((i) => i.id)).not.toContain(RENAME);
  });

  it.each([
    ["the new symbol's first day is another", "rename:OLDNAME:NEWNAME:2024-10-08"],
    ["the old symbol never traded", "rename:NOSUCHCO:NEWNAME:2024-10-09"],
    ["the new symbol never traded", "rename:OLDNAME:NOSUCHCO:2024-10-09"],
  ])("fails when %s", async (_, item) => {
    await expect(buildWith(`symbol_renamed,${item},,,,,`)).rejects.toThrow(/row 2: needs a Daily Bar of/);
  });

  it("fails when both symbols traded on one day", async () => {
    await expect(buildWith("symbol_renamed,rename:BOTHA:BOTHB:2024-10-09,,,,,")).rejects.toThrow(/2024-10-09.*BOTHA.*BOTHB/s);
  });

  it.each(["symbol_renamed,,NEWNAME,2024-10-09,,,", "symbol_renamed,break:NEWNAME:2024-10-09,,,,,", "reject_rename,rename:OLDNAME:NEWNAME,,,,,"])(
    "needs both symbols and the date: %s",
    async (row) => {
      await expect(buildWith(row)).rejects.toThrow(/needs a "rename:OLD:NEW:DATE" item ID/);
    },
  );
});

describe("reject_rename", () => {
  it("stops listing the pair and keeps two Securities", async () => {
    await buildWith(`reject_rename,${RENAME},,,,,`);
    expect((await renameItems()).map((i) => i.id)).not.toContain(RENAME);
    expect(await securityOf("NEWNAME")).not.toEqual(await securityOf("OLDNAME"));
  });

  it("fails for a pair that does not exist", async () => {
    await expect(buildWith("reject_rename,rename:OLDNAME:NOSUCHCO:2024-10-09,,,,,")).rejects.toThrow(/row 2: needs a Daily Bar of/);
  });
});
