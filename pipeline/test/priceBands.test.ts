import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "../src/build";
import { START_DATE } from "../src/config";
import { load } from "../src/load";
import { formatDaysWithoutPriceBands, tradingDaysWithoutPriceBands } from "../src/review";
import { createTestDb, type TestDb } from "./testDb";

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures/marketcap");

const ARCHIVE_10 = "pr/2026/NOV/PR101126.zip"; // ddmmyy member name, INDEX FLAG column
const ARCHIVE_11 = "pr/2026/NOV/PR111126.zip"; // ddmmyyyy member name, no INDEX FLAG column

const BANDS_WITH_FLAG = "SYMBOL,SERIES,SECURITY,HIGH/LOW,INDEX FLAG\nTCS,EQ,TATA CONSULTANCY SERV LT,H,Y\nINFY,BE,INFOSYS LTD,L,\n";
const BANDS_WITHOUT_FLAG = "SYMBOL,SERIES,SECURITY,HIGH/LOW\nTCS,EQ,TATA CONSULTANCY SERV LT,L\n";
const BANDS_EMPTY = "SYMBOL,SERIES,SECURITY,HIGH/LOW\n";

let t: TestDb;
let filesDir: string;

const member = (name: string) => fs.readFile(path.join(fixtures, "members", name));
async function writeArchive(relPath: string, bands: [string, string] | undefined, otherMembers: string[]) {
  const members: Record<string, Uint8Array> = Object.fromEntries(
    await Promise.all(otherMembers.map(async (n) => [n, await member(n)] as const)),
  );
  if (bands) members[bands[0]] = Buffer.from(bands[1]);
  await fs.mkdir(path.dirname(path.join(filesDir, relPath)), { recursive: true });
  await fs.writeFile(path.join(filesDir, relPath), zipSync(members));
}
const writeArchive10 = () => writeArchive(ARCHIVE_10, ["bh101126.csv", BANDS_WITH_FLAG], ["MCAP10112026.csv", "Pd101126.csv"]);
const writeArchive11 = (bands: string) => writeArchive(ARCHIVE_11, ["bh11112026.csv", bands], ["mcap11112026.csv", "pd11112026.csv"]);

beforeAll(async () => {
  t = await createTestDb();
  filesDir = await fs.mkdtemp(path.join(os.tmpdir(), "price-bands-test-"));
  await fs.cp(path.join(fixtures, "bhavcopies"), path.join(filesDir, "2026", "NOV"), { recursive: true });
  await writeArchive10();
  await writeArchive11(BANDS_WITHOUT_FLAG);
  await load(t.db, { filesDir, startDate: START_DATE });
  await build(t.db, { startDate: START_DATE, referenceDir: path.join(fixtures, "reference") });
});
afterAll(async () => {
  await t.drop();
  await fs.rm(filesDir, { recursive: true, force: true });
});

const staged = async () =>
  (
    await t.db.query(
      "SELECT source_file, line_number, trade_date::text, symbol, series, security, high_low, index_flag FROM staged.price_band_row ORDER BY source_file, line_number",
    )
  ).rows;

describe("load: price bands", () => {
  it("stages each line of the price-band member as received, dated from the member's name", async () => {
    expect(await staged()).toEqual([
      { source_file: ARCHIVE_10, line_number: 2, trade_date: "2026-11-10", symbol: "TCS", series: "EQ", security: "TATA CONSULTANCY SERV LT", high_low: "H", index_flag: "Y" },
      { source_file: ARCHIVE_10, line_number: 3, trade_date: "2026-11-10", symbol: "INFY", series: "BE", security: "INFOSYS LTD", high_low: "L", index_flag: "" },
      { source_file: ARCHIVE_11, line_number: 2, trade_date: "2026-11-11", symbol: "TCS", series: "EQ", security: "TATA CONSULTANCY SERV LT", high_low: "L", index_flag: "" },
    ]);
  });

  it("is safe to re-run", async () => {
    const first = await staged();
    await load(t.db, { filesDir, startDate: START_DATE });

    expect(await staged()).toEqual(first);
  });
});

describe("review: Trading Days without price bands", () => {
  it("lists Trading Days with Daily Bars whose price-band member is empty or missing", async () => {
    expect(await tradingDaysWithoutPriceBands(t.db)).toEqual([]);

    await writeArchive11(BANDS_EMPTY);
    await load(t.db, { filesDir, startDate: START_DATE });
    expect(await tradingDaysWithoutPriceBands(t.db)).toEqual(["2026-11-11"]);

    await writeArchive(ARCHIVE_10, undefined, ["MCAP10112026.csv", "Pd101126.csv"]);
    await load(t.db, { filesDir, startDate: START_DATE });
    const days = await tradingDaysWithoutPriceBands(t.db);

    expect(days).toEqual(["2026-11-10", "2026-11-11"]);
    expect(formatDaysWithoutPriceBands(days).join("\n")).toContain("2026-11-10");
  });
});
