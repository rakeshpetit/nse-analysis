import fs from "node:fs/promises";
import path from "node:path";
import { unzipSync } from "fflate";
import { PR_DIR } from "./config";
import { rawFilePaths } from "./rawFiles";

export interface HttpResponse {
  status: number;
  body: Buffer;
}

/** One GET. Resolves with whatever NSE answered, rejects on a network failure. */
export type Http = (url: string) => Promise<HttpResponse>;

export interface FetchOptions {
  filesDir: string;
  referenceDir: string;
  /** First Trading Day in scope (ISO date): where to start when `filesDir` has nothing in scope yet. */
  startDate: string;
  /** Today in IST (ISO date). */
  today: string;
  http: Http;
  /** Pause before each request after the first, so NSE is not hammered. */
  delayMs: number;
  /**
   * Fills an older range instead: every day in it without a file is asked for, both dates included,
   * and Reference Snapshots are left alone. `startDate` and `today` are then not used.
   */
  fill?: { from: string; to: string };
  /** Waits for the given milliseconds. Defaults to a real timer; tests pass a recorder. */
  sleep?: (ms: number) => Promise<void>;
}

export interface FetchResult {
  /** Paths written, relative to the directory they were written under. */
  saved: string[];
  /** Days NSE had no bhavcopy for (weekends, holidays, not yet published). */
  noFile: string[];
  /** Days NSE had no PR Archive for. */
  noPrArchive: string[];
  /** Everything that went wrong, one entry per day or snapshot. */
  failures: { what: string; reason: string }[];
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const DAY_MS = 86_400_000;
/**
 * Days before the newest Raw File that are looked at again, so a day that failed while a later
 * one succeeded is retried. Days already on disk cost no request; only holidays are asked again.
 */
const LOOKBACK_DAYS = 10;

const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * DAY_MS).toISOString().slice(0, 10);

function rawFilePath(iso: string): string {
  const [year, month, day] = iso.split("-") as [string, string, string];
  const mon = MONTHS[Number(month) - 1]!;
  return path.join(year, mon, `${day}${mon}${year}.csv`);
}

function bhavcopyUrl(iso: string): string {
  const [year, month, day] = iso.split("-");
  return `https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_${day}${month}${year}.csv`;
}

function prArchivePath(iso: string): string {
  const [year, month, day] = iso.split("-") as [string, string, string];
  return path.join(PR_DIR, year, MONTHS[Number(month) - 1]!, `PR${day}${month}${year.slice(2)}.zip`);
}

function prArchiveUrl(iso: string): string {
  return `https://nsearchives.nseindia.com/archives/equities/bhavcopy/pr/${path.basename(prArchivePath(iso))}`;
}

/** NSE serves HTML 404 pages with status 200. */
function isZip(body: Buffer): boolean {
  try {
    unzipSync(body, { filter: () => false });
    return true;
  } catch {
    return false;
  }
}

/** The date of the newest `DDMONYYYY.csv` Raw File under `dir` on or after startDate, if any. */
async function latestRawFileDate(dir: string, startDate: string): Promise<string | undefined> {
  let latest: string | undefined;
  const entries = await rawFilePaths(dir).catch(() => [] as string[]);
  for (const entry of entries) {
    const m = /(?:^|[\\/])(\d{2})([A-Z]{3})(\d{4})\.csv$/.exec(entry);
    const month = m ? MONTHS.indexOf(m[2]!) : -1;
    if (!m || month < 0) continue;
    const iso = `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[1]}`;
    if (iso >= startDate && (latest === undefined || iso > latest)) latest = iso;
  }
  return latest;
}

/** The newest PR Archive's date, from its `pr/YYYY/MON/PRddmmyy.zip` path. */
async function latestPrArchiveDate(filesDir: string): Promise<string | undefined> {
  const entries = await fs.readdir(path.join(filesDir, PR_DIR), { recursive: true }).catch(() => [] as string[]);
  return entries
    .map((entry) => /PR(\d{2})(\d{2})(\d{2})\.zip$/.exec(entry))
    .filter((m) => m !== null)
    .map((m) => `20${m[3]}-${m[2]}-${m[1]}`)
    .sort()
    .at(-1);
}

/** The Trading Days of the bhavcopies on disk. */
async function bhavcopyDays(filesDir: string): Promise<Set<string>> {
  const days = new Set<string>();
  const entries = await rawFilePaths(filesDir).catch(() => [] as string[]);
  for (const entry of entries) {
    if (!entry.endsWith(".csv")) continue;
    const handle = await fs.open(path.join(filesDir, entry));
    try {
      // the header and first row are well within this
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(1024), 0, 1024, 0);
      const day = bhavcopyDate(buffer.subarray(0, bytesRead));
      if (day) days.add(day);
    } finally {
      await handle.close();
    }
  }
  return days;
}

const exists = (file: string) => fs.access(file).then(() => true, () => false);

const MONTH_TITLES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The Trading Day a bhavcopy is for: the DATE1 of its first row, as an ISO date. */
function bhavcopyDate(body: Buffer): string | undefined {
  const line = body.toString("latin1").split(/\r?\n/)[1] ?? "";
  const m = /^\s*(\d{2})-([A-Za-z]{3})-(\d{4})\s*$/.exec((line.split(",")[2] ?? "").replace(/"/g, ""));
  const month = m ? MONTH_TITLES.findIndex((t) => t.toUpperCase() === m[2]!.toUpperCase()) : -1;
  return m && month >= 0 ? `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[1]}` : undefined;
}

/** Writes bytes to a new file; never replaces one that is already there. */
async function saveNew(file: string, bytes: Buffer): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, bytes);
  try {
    await fs.link(tmp, file); // fails if file exists, unlike rename
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

interface Snapshot {
  name: string;
  dir: string;
  ext: string;
  url: (opts: FetchOptions) => string;
  /** Throws if the body is not the data NSE should have served (an HTML error page, say). */
  check: (body: Buffer) => void;
}

const isoToNse = (iso: string) => iso.split("-").reverse().join("-");

function checkCsv(header: string): (body: Buffer) => void {
  return (body) => {
    if (!body.toString("latin1").toUpperCase().startsWith(header)) throw new Error(`not the expected CSV (no "${header}" header)`);
  };
}

const SNAPSHOTS: Snapshot[] = [
  {
    name: "corporate-actions",
    dir: "corporate-actions",
    ext: "json",
    url: (o) =>
      "https://www.nseindia.com/api/corporates-corporateActions?index=equities" +
      `&from_date=${isoToNse(o.startDate)}&to_date=${isoToNse(o.today)}`,
    check: (body) => {
      if (!Array.isArray(JSON.parse(body.toString("utf8")))) throw new Error("not a JSON array");
    },
  },
  {
    name: "symbol-changes",
    dir: "symbol-changes",
    ext: "csv",
    url: () => "https://nsearchives.nseindia.com/content/equities/symbolchange.csv",
    check: checkCsv("NAME OF THE COMPANY"),
  },
  {
    name: "name-changes",
    dir: "name-changes",
    ext: "csv",
    url: () => "https://nsearchives.nseindia.com/content/equities/namechange.csv",
    check: checkCsv("SYMBOL,OLD NAME"),
  },
  {
    name: "equity-list",
    dir: "equity-list",
    ext: "csv",
    url: () => "https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv",
    check: checkCsv("SYMBOL,NAME OF COMPANY"),
  },
];

/**
 * Brings the Raw Files and Reference Snapshots up to date. Every day without a file, from
 * shortly before the newest one up to today, is requested, and what NSE serves is saved
 * untouched. Days with no file are skipped. Each of today's snapshots is saved once. One day
 * or snapshot failing does not stop the others.
 */
export async function fetchInputs(opts: FetchOptions): Promise<FetchResult> {
  const result: FetchResult = { saved: [], noFile: [], noPrArchive: [], failures: [] };
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let requested = false;
  const get = async (url: string) => {
    if (requested) await sleep(opts.delayMs);
    requested = true;
    return opts.http(url);
  };
  const fail = (what: string, err: unknown) =>
    result.failures.push({ what, reason: err instanceof Error ? err.message : String(err) });

  const latest = await latestRawFileDate(opts.filesDir, opts.startDate);
  const first = latest === undefined ? opts.startDate : [opts.startDate, addDays(latest, 1 - LOOKBACK_DAYS)].sort().at(-1)!;
  const lastDay = opts.fill?.to ?? opts.today;
  for (let day = opts.fill?.from ?? first; day <= lastDay; day = addDays(day, 1)) {
    const target = path.join(opts.filesDir, rawFilePath(day));
    if (await exists(target)) continue;
    try {
      const response = await get(bhavcopyUrl(day));
      if (response.status === 404) result.noFile.push(day);
      else if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
      else {
        checkCsv("SYMBOL")(response.body);
        // On some non-trading days NSE serves the previous day's file instead of a 404.
        if (bhavcopyDate(response.body) !== day) result.noFile.push(day);
        else {
          await saveNew(target, response.body);
          result.saved.push(path.join("files", rawFilePath(day)));
        }
      }
    } catch (err) {
      fail(day, err);
    }
  }

  const latestPr = await latestPrArchiveDate(opts.filesDir);
  const lookbackFrom = latestPr === undefined ? opts.startDate : addDays(latestPr, 1 - LOOKBACK_DAYS);
  // A backfill is long enough for a request to fail well before the look-back window.
  const tradingDays = await bhavcopyDays(opts.filesDir);
  for (let day = opts.fill?.from ?? opts.startDate; day <= lastDay; day = addDays(day, 1)) {
    if ((opts.fill || day < lookbackFrom) && !tradingDays.has(day)) continue;
    const target = path.join(opts.filesDir, prArchivePath(day));
    if (await exists(target)) continue;
    try {
      const response = await get(prArchiveUrl(day));
      if (response.status === 404) result.noPrArchive.push(day);
      else if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
      else if (!isZip(response.body)) result.noPrArchive.push(day);
      else {
        await saveNew(target, response.body);
        result.saved.push(path.join("files", prArchivePath(day)));
      }
    } catch (err) {
      fail(`PR Archive ${day}`, err);
    }
  }

  if (opts.fill) return result;
  for (const snapshot of SNAPSHOTS) {
    const rel = path.join(snapshot.dir, `${opts.today}.${snapshot.ext}`);
    const target = path.join(opts.referenceDir, rel);
    if (await exists(target)) continue;
    try {
      const response = await get(snapshot.url(opts));
      if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
      snapshot.check(response.body);
      await saveNew(target, response.body);
      result.saved.push(path.join("reference", rel));
    } catch (err) {
      fail(snapshot.name, err);
    }
  }
  return result;
}

/** Today's date in India (NSE's time zone) as an ISO date. */
export function todayIst(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** The lines `fetch` prints: what was saved and what went wrong. */
export function formatFetchResult(r: FetchResult): string[] {
  const lines = [`fetch: saved ${r.saved.length} file(s)`, ...r.saved.map((f) => `  ${f}`)];
  if (r.noFile.length > 0) lines.push(`  ${r.noFile.length} day(s) with no bhavcopy on NSE (weekends, holidays, not yet published)`);
  if (r.noPrArchive.length > 0) lines.push(`  ${r.noPrArchive.length} day(s) with no PR Archive on NSE (weekends, holidays, not yet published)`);
  for (const f of r.failures) lines.push(`  FAILED ${f.what}: ${f.reason}`);
  if (r.failures.length > 0) lines.push("  Run fetch again to retry the failed ones.");
  return lines;
}
