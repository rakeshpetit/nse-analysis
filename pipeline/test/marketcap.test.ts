import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "../src/build";
import { START_DATE } from "../src/config";
import { load } from "../src/load";
import {
  formatDaysWithoutBenchmark,
  formatMarketCapMismatches,
  marketCapMismatches,
  MARKET_CAP_LINES,
  tradingDaysWithoutBenchmark,
  type MarketCapMismatch,
} from "../src/review";
import { createTestDb, type TestDb } from "./testDb";

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures/marketcap");

const ARCHIVE_10 = "pr/2026/NOV/PR101126.zip"; // member names as in 2024
const ARCHIVE_11 = "pr/2026/NOV/PR111126.zip"; // and as in 2026

let t: TestDb;
let filesDir: string;

async function writeZip(relPath: string, members: Record<string, Uint8Array>) {
  await fs.mkdir(path.dirname(path.join(filesDir, relPath)), { recursive: true });
  await fs.writeFile(path.join(filesDir, relPath), zipSync(members));
}
const member = (name: string) => fs.readFile(path.join(fixtures, "members", name));

beforeAll(async () => {
  t = await createTestDb();
  filesDir = await fs.mkdtemp(path.join(os.tmpdir(), "marketcap-test-"));
  await fs.cp(path.join(fixtures, "bhavcopies"), path.join(filesDir, "2026", "NOV"), { recursive: true });
  for (const [archive, names] of [[ARCHIVE_10, ["MCAP10112026.csv", "Pd101126.csv"]], [ARCHIVE_11, ["mcap11112026.csv", "pd11112026.csv"]]] as const) {
    await writeZip(archive, Object.fromEntries(await Promise.all(names.map(async (n) => [n, await member(n)] as const))));
  }
  await load(t.db, { filesDir, startDate: START_DATE });
  await build(t.db, { startDate: START_DATE, referenceDir: path.join(fixtures, "reference") });
});
afterAll(async () => {
  await t.drop();
  await fs.rm(filesDir, { recursive: true, force: true });
});

describe("load", () => {
  it("stages every line of a Market Cap File as received, totals included, traceable to its archive and line", async () => {
    const { rows } = await t.db.query(
      `SELECT * FROM staged.mcap_row WHERE source_file = $1 AND btrim(symbol) IN ('TCS', 'Total') ORDER BY line_number`,
      [ARCHIVE_11],
    );

    expect(rows).toEqual([
      {
        source_file: ARCHIVE_11,
        line_number: 4, // header is line 1
        trade_date: "11 NOV 2026",
        symbol: "TCS       ",
        series: "BE",
        security_name: "Tata Consultancy    ",
        category: "Equity",
        last_trade_date: "11 NOV 2026",
        face_value: " 5.00",
        issue_size: "  3000000000",
        close_price: "   3000.00",
        market_cap: "  9000000000000.00",
      },
      expect.objectContaining({ line_number: 12, symbol: "Total     ", series: "" }),
    ]);
  });

  it("stages only the index lines of the price-data member, dated from its name", async () => {
    const { rows } = await t.db.query(
      "SELECT source_file, trade_date::text, security FROM staged.index_row ORDER BY source_file, line_number",
    );

    expect(rows.filter((r) => r.source_file === ARCHIVE_10)).toEqual(
      ["Nifty50 Value 20", "NIFTY50 EQL Wgt", "Nifty 50", "Nifty 500", "NIFTY 50 Sec"].map((security) => ({
        source_file: ARCHIVE_10,
        trade_date: "2026-11-10",
        security,
      })),
    );
    expect(new Set(rows.filter((r) => r.source_file === ARCHIVE_11).map((r) => r.trade_date))).toEqual(new Set(["2026-11-11"]));
  });

  it("does not add rows when run again", async () => {
    const count = () =>
      t.db.query("SELECT (SELECT count(*) FROM staged.mcap_row) AS mcap, (SELECT count(*) FROM staged.index_row) AS idx");
    const before = (await count()).rows;

    await load(t.db, { filesDir, startDate: START_DATE });

    expect((await count()).rows).toEqual(before);
  });

  it("fails on a PR Archive with neither member", async () => {
    const other = "pr/2026/NOV/PR121126.zip";
    await writeZip(other, { "etf12112026.csv": Buffer.from("other") });
    try {
      await expect(load(t.db, { filesDir, startDate: START_DATE })).rejects.toThrow(other);
    } finally {
      await fs.rm(path.join(filesDir, other));
    }
  });
});

describe("build: Benchmark", () => {
  it("records the NIFTY 50 close of each Trading Day, whatever the case of its name and never another index's", async () => {
    const { rows } = await t.db.query("SELECT trade_date::text, close::text FROM core.benchmark_close ORDER BY 1");

    expect(rows).toEqual([
      { trade_date: "2026-11-10", close: "25278.70" },
      { trade_date: "2026-11-11", close: "25299.35" },
    ]);
  });
});

describe("review: Trading Days without a Benchmark close", () => {
  it("lists Trading Days that have Daily Bars but no Benchmark close", async () => {
    expect(await tradingDaysWithoutBenchmark(t.db)).toEqual([]);
    await t.db.query("DELETE FROM core.benchmark_close WHERE trade_date = '2026-11-10'");

    const days = await tradingDaysWithoutBenchmark(t.db);

    expect(days).toEqual(["2026-11-10"]);
    expect(formatDaysWithoutBenchmark(days).join("\n")).toContain("2026-11-10");
  });
});

describe("build: Issue Size", () => {
  it("records the Issue Size of each EQ and BE Security on a Trading Day, and nothing else", async () => {
    const { rows } = await t.db.query(
      "SELECT symbol, trade_date::text, issue_size::text FROM core.issue_size WHERE trade_date = '2026-11-11' ORDER BY symbol",
    );

    expect(rows).toEqual([
      { symbol: "HCLTECH", trade_date: "2026-11-11", issue_size: "2000000000" },
      { symbol: "INFY", trade_date: "2026-11-11", issue_size: "4000000000" },
      { symbol: "NEWCO", trade_date: "2026-11-11", issue_size: "50000000" },
      { symbol: "RELIANCE", trade_date: "2026-11-11", issue_size: "10000000000" },
      { symbol: "TCS", trade_date: "2026-11-11", issue_size: "3000000000" },
      { symbol: "WIPRO", trade_date: "2026-11-11", issue_size: "5000000000" },
    ]); // no SM series, no totals lines (Listed, Permitted, Total), no symbol that never traded
  });

  it("follows a Security across a rename, as Daily Bars do", async () => {
    const { rows } = await t.db.query(
      `SELECT i.symbol, i.trade_date::text, i.security_id = b.security_id AS same_as_bar
       FROM core.issue_size i JOIN core.daily_bar b USING (symbol, trade_date)
       WHERE i.symbol IN ('OLDCO', 'NEWCO') ORDER BY i.trade_date`,
    );
    const ids = await t.db.query("SELECT DISTINCT security_id FROM core.issue_size WHERE symbol IN ('OLDCO', 'NEWCO')");

    expect(rows).toEqual([
      { symbol: "OLDCO", trade_date: "2026-11-10", same_as_bar: true },
      { symbol: "NEWCO", trade_date: "2026-11-11", same_as_bar: true },
    ]);
    expect(ids.rows).toHaveLength(1);
  });

  it("gives every EQ and BE Security in the Market Cap File an Issue Size for that day", async () => {
    // SETFNIF50 is an ETF, which Market Cap Files leave out.
    const { rows } = await t.db.query(
      `SELECT b.symbol FROM core.daily_bar b
       WHERE b.trade_date = '2026-11-11' AND b.series IN ('EQ', 'BE') AND b.symbol <> 'SETFNIF50'
         AND NOT EXISTS (SELECT 1 FROM core.issue_size i WHERE i.security_id = b.security_id AND i.trade_date = b.trade_date)`,
    );

    expect(rows).toEqual([]);
  });
});

describe("review: Market Cap mismatches", () => {
  it("lists Security-days where Issue Size × unadjusted close is more than 0.5% from the file's Market Cap", async () => {
    const mismatches = await marketCapMismatches(t.db);

    // WIPRO is 0.4% off, so it is not listed; HCLTECH is 0.6% off
    expect(mismatches).toEqual([
      expect.objectContaining({ symbol: "HCLTECH", tradeDate: "2026-11-11" }),
      expect.objectContaining({
        symbol: "RELIANCE",
        tradeDate: "2026-11-11",
        issueSize: "10000000000",
        close: "1000.00",
        marketCap: "10000000000000.00",
        fileMarketCap: "11000000000000.00",
      }),
    ]);
  });
});

describe("review: a long list of Market Cap mismatches", () => {
  const mismatch = (n: number): MarketCapMismatch => ({
    symbol: `S${n}`,
    tradeDate: "2026-11-11",
    issueSize: "1",
    close: "1",
    marketCap: "1",
    fileMarketCap: "1",
    difference: String((n % 2 ? -1 : 1) * (n / 1000)),
  });

  it("prints the count and only the worst", () => {
    const lines = formatMarketCapMismatches(Array.from({ length: MARKET_CAP_LINES + 5 }, (_, i) => mismatch(i + 1)));

    expect(lines[0]).toContain(`${MARKET_CAP_LINES + 5} Security-day(s)`);
    expect(lines).toHaveLength(MARKET_CAP_LINES + 1);
    expect(lines[1]).toContain("S25:");
    expect(lines.join("\n")).not.toContain("S5:");
  });
});
