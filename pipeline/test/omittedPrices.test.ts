import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { zipSync } from "fflate";
import { afterEach, beforeEach, expect, it } from "vitest";
import { build } from "../src/build";
import { load } from "../src/load";
import { createTestDb, type TestDb } from "./testDb";

const startDate = "2026-11-01";
const BHAVCOPY_HEADER = "SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, LAST_PRICE, CLOSE_PRICE, AVG_PRICE, TTL_TRD_QNTY, TURNOVER_LACS, NO_OF_TRADES, DELIV_QTY, DELIV_PER";
const PRICE_DATA_HEADER = "MKT,SERIES,SYMBOL,SECURITY,PREV_CL_PR,OPEN_PRICE,HIGH_PRICE,LOW_PRICE,CLOSE_PRICE,NET_TRDVAL,NET_TRDQTY,IND_SEC,CORP_IND,TRADES,HI_52_WK,LO_52_WK";
const INFY = "INFY, EQ, 10-Nov-2026, 100.00, 101.00, 103.00, 99.00, 102.00, 102.50, 101.00, 1000, 1.01, 10, 500, 50.00";
const priceData = (series: string, symbol: string) => `N,${series},${symbol},${symbol} LTD,      50.00,      51.00,      53.00,      49.00,      52.00,     5150000.00,100000,N, ,42,      60.00,      40.00`;

let t: TestDb;
let filesDir: string;
beforeEach(async () => {
  t = await createTestDb();
  filesDir = await fs.mkdtemp(path.join(os.tmpdir(), "omitted-prices-test-"));
});
afterEach(async () => {
  await t.drop();
  await fs.rm(filesDir, { recursive: true, force: true });
});

async function writeBhavcopy(...rows: string[]) {
  await fs.mkdir(path.join(filesDir, "2026/NOV"), { recursive: true });
  await fs.writeFile(path.join(filesDir, "2026/NOV/10NOV2026.csv"), [BHAVCOPY_HEADER, ...rows].join("\r\n"));
}
async function writeArchive(...rows: string[]) {
  await fs.mkdir(path.join(filesDir, "pr/2026/NOV"), { recursive: true });
  const member = Buffer.from([PRICE_DATA_HEADER, ...rows].join("\r\n"));
  await fs.writeFile(path.join(filesDir, "pr/2026/NOV/PR101126.zip"), zipSync({ "Pd101126.csv": member }));
}
async function bars() {
  await load(t.db, { filesDir, startDate });
  await build(t.db, { startDate });
  return (await t.db.query("SELECT symbol, series, last::float8, close::float8 FROM adjusted.daily_bar ORDER BY symbol")).rows;
}

it("takes a Security the Bhavcopy leaves out from the price-data member", async () => {
  await writeBhavcopy(INFY);
  await writeArchive(priceData("EQ", "INFY"), priceData("BE", "DMART"), priceData("GB", "SGBJUN28"), " ,EQ, ,COMPULSORY ROLLING STOCKS, , , , , , , , , , , ,");

  expect(await bars()).toEqual([
    { symbol: "DMART", series: "BE", last: null, close: 52 },
    { symbol: "INFY", series: "EQ", last: 102, close: 102.5 },
  ]);
  const { rows } = await t.db.query(
    `SELECT trade_date::text, prev_close::float8, open::float8, high::float8, low::float8, avg_price, traded_qty, turnover_lacs::float8, trades, delivery_qty
     FROM core.daily_bar WHERE symbol = 'DMART'`,
  );
  expect(rows).toEqual([
    { trade_date: "2026-11-10", prev_close: 50, open: 51, high: 53, low: 49, avg_price: null, traded_qty: "100000", turnover_lacs: 51.5, trades: "42", delivery_qty: null },
  ]);
});

it("takes the whole Trading Day from it when there is no Bhavcopy, until there is one", async () => {
  await writeArchive(priceData("EQ", "INFY"));
  expect(await bars()).toEqual([{ symbol: "INFY", series: "EQ", last: null, close: 52 }]);

  await writeBhavcopy(INFY);
  expect(await bars()).toEqual([{ symbol: "INFY", series: "EQ", last: 102, close: 102.5 }]);
});
