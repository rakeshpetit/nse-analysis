import fs from "node:fs/promises";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { unzipSync } from "fflate";
import { withTransaction, type Db } from "./db";
import { PR_DIR } from "./config";
import { rawFilePaths } from "./rawFiles";

export interface LoadOptions {
  filesDir: string;
  startDate: string;
}

/** Header names of the Raw File layout, in order, as lower-case column names. */
const COLUMNS = [
  "symbol",
  "series",
  "date1",
  "prev_close",
  "open_price",
  "high_price",
  "low_price",
  "last_price",
  "close_price",
  "avg_price",
  "ttl_trd_qnty",
  "turnover_lacs",
  "no_of_trades",
  "deliv_qty",
  "deliv_per",
];

/** Header names of the Market Cap File layout, in order, and the `staged.mcap_row` columns they load into. */
const MCAP_HEADER = [
  "Trade Date",
  "Symbol",
  "Series",
  "Security Name",
  "Category",
  "Last Trade Date",
  "Face Value(Rs.)",
  "Issue Size",
  "Close Price/Paid up value(Rs.)",
  "Market Cap(Rs.)",
];
const MCAP_COLUMNS = [
  "trade_date",
  "symbol",
  "series",
  "security_name",
  "category",
  "last_trade_date",
  "face_value",
  "issue_size",
  "close_price",
  "market_cap",
];

/** A price-data member's header, and the `staged.index_row` columns it loads into. */
const PRICE_DATA_HEADER = [
  "MKT",
  "SERIES",
  "SYMBOL",
  "SECURITY",
  "PREV_CL_PR",
  "OPEN_PRICE",
  "HIGH_PRICE",
  "LOW_PRICE",
  "CLOSE_PRICE",
  "NET_TRDVAL",
  "NET_TRDQTY",
  "IND_SEC",
  "CORP_IND",
  "TRADES",
  "HI_52_WK",
  "LO_52_WK",
];
const PRICE_DATA_COLUMNS = PRICE_DATA_HEADER.map((h) => h.toLowerCase());

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** ISO date from a `DDMONYYYY.csv` file name, or undefined if it isn't one. */
function bhavcopyFileDate(relPath: string): string | undefined {
  const m = /(?:^|\/)(\d{2})([A-Z]{3})(\d{4})\.csv$/.exec(relPath);
  const month = m ? MONTHS.indexOf(m[2]!) : -1;
  if (!m || month < 0) return undefined;
  return `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[1]}`;
}

/** ISO date from a PR Archive's `PRddmmyy.zip` path, or undefined if it isn't one. */
function prArchiveDate(relPath: string): string | undefined {
  const m = /(?:^|\/)PR(\d{2})(\d{2})(\d{2})\.zip$/.exec(relPath);
  return m && relPath.startsWith(`${PR_DIR}/`) ? `20${m[3]}-${m[2]}-${m[1]}` : undefined;
}

/**
 * Relative paths (forward slashes) of every Raw File under dir that dateOf recognises and
 * dates on or after startDate, sorted. Older files are skipped before they are opened:
 * they use other layouts (ADR 0002). Files are only ever read, never deleted.
 */
async function listRawFiles(dir: string, startDate: string, dateOf: (relPath: string) => string | undefined): Promise<string[]> {
  return (await rawFilePaths(dir)).filter((e) => (dateOf(e) ?? "") >= startDate).sort();
}

interface CsvRecord {
  record: string[];
  info: { lines: number };
}

/** How one kind of CSV is read and where its Staged Rows go. */
interface Layout {
  table: string;
  /** Lower-case header names the CSV must start with. */
  header: string[];
  columns: string[];
  /** Totals and heading lines are shorter than the other lines. */
  relaxColumns: boolean;
  /** How many of the last `header` names a file may leave out. */
  optionalTrailingHeaders?: number;
}

const BHAVCOPY: Layout = { table: "staged.bhavcopy_row", header: COLUMNS, columns: COLUMNS, relaxColumns: false };
const MARKET_CAP: Layout = {
  table: "staged.mcap_row",
  header: MCAP_HEADER.map((h) => h.toLowerCase()),
  columns: MCAP_COLUMNS,
  relaxColumns: true,
};
/** The price-band member's header. Some archives have no `INDEX FLAG` column, so it may be missing. */
const PRICE_BAND_COLUMNS = ["symbol", "series", "security", "high_low", "index_flag"];
const PRICE_BAND: Layout = {
  table: "staged.price_band_row",
  header: ["symbol", "series", "security", "high/low", "index flag"],
  columns: PRICE_BAND_COLUMNS,
  relaxColumns: true,
  optionalTrailingHeaders: 1,
};

const PRICE_DATA: Layout = {
  table: "staged.index_row",
  header: PRICE_DATA_COLUMNS,
  columns: PRICE_DATA_COLUMNS,
  relaxColumns: true,
};
/** The same member's EQ and BE lines that the day's Bhavcopy leaves out (pipeline/README.md, "PR Archives"). */
const OMITTED_PRICES: Layout = { ...PRICE_DATA, table: "staged.omitted_price_row" };

function parseCsv(text: string, name: string, layout: Layout): CsvRecord[] {
  const records = parse(text, {
    bom: true,
    info: true,
    skip_empty_lines: true,
    relax_column_count: layout.relaxColumns,
    relax_quotes: layout === PRICE_DATA,
  }) as unknown as CsvRecord[];

  const [header, ...rows] = records;
  const names = header?.record.map((h) => h.trim().toLowerCase());
  const shortest = layout.header.length - (layout.optionalTrailingHeaders ?? 0);
  if (!names || names.length < shortest || names.join(",") !== layout.header.slice(0, names.length).join(",")) {
    throw new Error(`${name}: unexpected header ${JSON.stringify(header?.record)}`);
  }
  return rows;
}

/** The Staged Rows one CSV contributes; `extra` holds columns that are the same on every row. */
interface Staging {
  layout: Layout;
  rows: CsvRecord[];
  extra?: Record<string, { type: string; value: string }>;
}

/**
 * Replaces the Staged Rows of one Raw File with its current lines, in a single
 * transaction, so re-running never duplicates or leaves a half-loaded file.
 */
async function stageFile(db: Db, relPath: string, stagings: Staging[]): Promise<number> {
  await withTransaction(db, async (client) => {
    for (const { layout, rows, extra = {} } of stagings) {
      const names = [...layout.columns, ...Object.keys(extra)];
      const values: (string | number)[][] = [
        rows.map(() => relPath),
        rows.map((r) => r.info.lines),
        ...layout.columns.map((_, i) => rows.map((r) => r.record[i] ?? "")),
        ...Object.values(extra).map((e) => rows.map(() => e.value)),
      ];
      const casts = ["text[]", "int[]", ...layout.columns.map(() => "text[]"), ...Object.values(extra).map((e) => `${e.type}[]`)];
      await client.query(`DELETE FROM ${layout.table} WHERE source_file = $1`, [relPath]);
      await client.query(
        `INSERT INTO ${layout.table} (source_file, line_number, ${names.join(", ")})
         SELECT * FROM unnest(${casts.map((c, i) => `$${i + 1}::${c}`).join(", ")})`,
        values,
      );
    }
  });
  return stagings.reduce((total, s) => total + s.rows.length, 0);
}

async function stageBhavcopy(db: Db, filesDir: string, relPath: string): Promise<number> {
  const text = await fs.readFile(path.join(filesDir, relPath), "utf8");
  return stageFile(db, relPath, [{ layout: BHAVCOPY, rows: parseCsv(text, relPath, BHAVCOPY) }]);
}

const MCAP_MEMBER = /^mcap\d{8}\.csv$/i;
/** The price-data member is dated ddmmyy in 2024 and ddmmyyyy later. */
const PRICE_DATA_MEMBER = /^pd(\d{2})(\d{2})(?:20)?(\d{2})\.csv$/i;
const PRICE_BAND_MEMBER = /^bh(\d{2})(\d{2})(?:20)?(\d{2})\.csv$/i;

/** The rows of the price-data member that are indices: flagged as one, with no symbol. */
function indexRows(rows: CsvRecord[]): CsvRecord[] {
  const symbol = PRICE_DATA_COLUMNS.indexOf("symbol");
  const isIndex = PRICE_DATA_COLUMNS.indexOf("ind_sec");
  return rows.filter((r) => r.record[isIndex]?.trim() === "Y" && r.record[symbol]?.trim() === "");
}

/** The EQ and BE rows of the price-data member whose symbol has none in the day's staged Bhavcopy. */
async function omittedRows(db: Db, rows: CsvRecord[], day: string): Promise<CsvRecord[]> {
  const [year, month, dayOfMonth] = day.split("-") as [string, string, string];
  const mon = MONTHS[Number(month) - 1]!;
  const { rows: staged } = await db.query<{ symbol: string }>(
    `SELECT btrim(symbol) AS symbol FROM staged.bhavcopy_row WHERE source_file = $1 AND btrim(series) IN ('EQ', 'BE')`,
    [`${year}/${mon}/${dayOfMonth}${mon}${year}.csv`],
  );
  const inBhavcopy = new Set(staged.map((r) => r.symbol));
  const symbol = PRICE_DATA_COLUMNS.indexOf("symbol");
  const series = PRICE_DATA_COLUMNS.indexOf("series");
  return rows.filter((r) => {
    const ticker = r.record[symbol]?.trim() ?? "";
    // The member's heading lines have a Series and no symbol.
    return ticker !== "" && ["EQ", "BE"].includes(r.record[series]?.trim() ?? "") && !inBhavcopy.has(ticker);
  });
}

/** Stages the Market Cap File, Index Closes, price bands and omitted prices of one PR Archive, read straight from the zip. */
async function stagePrArchive(db: Db, filesDir: string, relPath: string): Promise<number> {
  const zip = await fs.readFile(path.join(filesDir, relPath));
  let members: [string, Uint8Array][];
  try {
    members = Object.entries(unzipSync(zip, { filter: (m) => MCAP_MEMBER.test(m.name) || PRICE_DATA_MEMBER.test(m.name) || PRICE_BAND_MEMBER.test(m.name) }));
  } catch (err) {
    throw new Error(`${relPath}: not a readable zip (${(err as Error).message})`);
  }
  if (members.length === 0) throw new Error(`${relPath}: has neither a Market Cap File nor a price-data member`);

  const stagings = (await Promise.all(members.map(async ([name, bytes]): Promise<Staging | Staging[]> => {
    const text = Buffer.from(bytes).toString("utf8");
    const priceBand = PRICE_BAND_MEMBER.exec(name);
    if (priceBand) {
      const [, day, month, year] = priceBand;
      return {
        layout: PRICE_BAND,
        rows: parseCsv(text, `${relPath}:${name}`, PRICE_BAND),
        extra: { trade_date: { type: "date", value: `20${year}-${month}-${day}` } },
      };
    }
    const priceData = PRICE_DATA_MEMBER.exec(name);
    if (!priceData) return { layout: MARKET_CAP, rows: parseCsv(text, `${relPath}:${name}`, MARKET_CAP) };
    const [, day, month, year] = priceData;
    const rows = parseCsv(text, `${relPath}:${name}`, PRICE_DATA);
    // the member has no date column
    const tradeDate = `20${year}-${month}-${day}`;
    const extra = { trade_date: { type: "date", value: tradeDate } };
    return [
      { layout: PRICE_DATA, rows: indexRows(rows), extra },
      { layout: OMITTED_PRICES, rows: await omittedRows(db, rows, tradeDate), extra },
    ];
  }))).flat();
  // An archive that loses its price-band member must not keep rows staged from an earlier load.
  if (!stagings.some((s) => s.layout === PRICE_BAND)) stagings.push({ layout: PRICE_BAND, rows: [], extra: { trade_date: { type: "date", value: "1970-01-01" } } });
  return stageFile(db, relPath, stagings);
}

export interface LoadResult {
  /** Bhavcopies and PR Archives staged. */
  files: number;
  rows: number;
}

/** Drops the Staged Rows of files that are gone, so they cannot contradict the files that replaced them. */
async function unstageMissing(db: Db, layouts: Layout[], relPaths: string[]): Promise<void> {
  for (const { table } of layouts) {
    await db.query(
      `DELETE FROM ${table} staged WHERE NOT EXISTS (SELECT 1 FROM unnest($1::text[]) kept WHERE kept = staged.source_file)`,
      [relPaths],
    );
  }
}

export async function load(db: Db, opts: LoadOptions): Promise<LoadResult> {
  const result: LoadResult = { files: 0, rows: 0 };
  for (const { dateOf, stage, layouts } of [
    { dateOf: bhavcopyFileDate, stage: stageBhavcopy, layouts: [BHAVCOPY] },
    { dateOf: prArchiveDate, stage: stagePrArchive, layouts: [MARKET_CAP, PRICE_DATA, OMITTED_PRICES, PRICE_BAND] },
  ]) {
    const relPaths = await listRawFiles(opts.filesDir, opts.startDate, dateOf);
    for (const relPath of relPaths) {
      result.rows += await stage(db, opts.filesDir, relPath);
      result.files += 1;
    }
    await unstageMissing(db, layouts, relPaths);
  }
  return result;
}
