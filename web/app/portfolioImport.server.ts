import { randomUUID } from "node:crypto";
import { existsSync, linkSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isCalendarDate, localFileStamp } from "./dates";
import { workOutPortfolio } from "./portfolio";
import {
  inTemporaryDirectory,
  lockPortfolioFile,
  namingDamage,
  openPortfolioFile,
  PortfolioFileError,
  type PortfolioFile,
} from "./portfolioFile.server";

export interface PortfolioSummary {
  entryCount: number;
  /** Null without entries. */
  latestDate: string | null;
}

/** Null when no file is there, and "unreadable" when it is damaged or not one this app reads. */
export type CurrentPortfolio = PortfolioSummary | "unreadable" | null;

/** A file that can be imported, checked and upgraded to this app's schema version. */
export interface ReadableImport {
  bytes: Uint8Array;
  summary: PortfolioSummary;
}

/** What SQLite may leave beside a database, and would apply to whichever file has that name next. */
const SIDE_FILE_SUFFIXES = ["-wal", "-shm", "-journal"];

export function describePortfolio(file: string): CurrentPortfolio {
  try {
    using portfolio = openPortfolioFile(file);
    return portfolio && namingDamage(file, () => summarise(portfolio));
  } catch (error) {
    if (error instanceof PortfolioFileError) return "unreadable";
    throw error;
  }
}

export function checkImport(bytes: Uint8Array): ReadableImport | { refusal: string } {
  return inTemporaryDirectory((dir) => {
    const file = path.join(dir, "import.sqlite");
    writeFileSync(file, bytes);
    try {
      using portfolio = openPortfolioFile(file)!;
      const copy = portfolio.checkedCopy();
      return namingDamage(file, () => {
        // Read here so that a file without one of its tables is refused.
        portfolio.exportState();
        portfolio.strategies();
        portfolio.plans();
        if (!entriesMakeSense(portfolio)) throw new PortfolioFileError(file, "has entries that make no sense");
        return { bytes: copy, summary: summarise(portfolio) };
      });
    } catch (error) {
      if (error instanceof PortfolioFileError) return { refusal: `That file ${error.problem}` };
      throw error;
    }
  });
}

/** Whether the page could show them: a file may be sound SQLite and still have been altered by hand. */
function entriesMakeSense(portfolio: PortfolioFile): boolean {
  const contents = portfolio.entries().map((e) => e.content);
  try {
    const { cashPaise, oversales, invalidActions } = workOutPortfolio(contents);
    return (
      contents.every((c) => isCalendarDate(c.date)) &&
      Number.isSafeInteger(cashPaise) &&
      oversales.length === 0 &&
      invalidActions.length === 0
    );
  } catch {
    return false;
  }
}

function summarise(portfolio: PortfolioFile): PortfolioSummary {
  const dates = portfolio.entries().map((e) => e.content.date);
  return { entryCount: dates.length, latestDate: dates.sort().at(-1) ?? null };
}

/** `setAside` is where the one it replaced is now; null if there was none. */
export function importPortfolio(file: string, incoming: ReadableImport, now: Date): { setAside: string | null } {
  mkdirSync(path.dirname(file), { recursive: true });
  const incomingFile = `${file}.importing-${randomUUID()}`;
  try {
    writeFileSync(incomingFile, incoming.bytes, { flag: "wx", mode: 0o600, flush: true });
    using _lock = existsSync(file) ? lockPortfolioFile(file) : null;
    return { setAside: swapIn(file, incomingFile, now) };
  } finally {
    rmSync(incomingFile, { force: true });
  }
}

/** Until the last step, which either happens or doesn't, the current file is still in place. */
function swapIn(file: string, incomingFile: string, now: Date): string | null {
  const hadFile = existsSync(file);
  const setAside = freeSetAsideName(file, now);
  const undo: (() => void)[] = [];
  try {
    if (hadFile) {
      linkSync(file, setAside);
      undo.push(() => rmSync(setAside));
    }
    for (const suffix of SIDE_FILE_SUFFIXES) {
      if (!existsSync(file + suffix)) continue;
      renameSync(file + suffix, setAside + suffix);
      undo.push(() => renameSync(setAside + suffix, file + suffix));
    }
    renameSync(incomingFile, file);
    return hadFile ? setAside : null;
  } catch (error) {
    for (const step of undo.reverse()) step();
    throw error;
  }
}

function freeSetAsideName(file: string, now: Date): string {
  const { dir, name, ext } = path.parse(file);
  const dated = `${name}-replaced-${localFileStamp(now)}`;
  for (let attempt = 1; ; attempt++) {
    const candidate = path.join(dir, `${dated}${attempt === 1 ? "" : `-${attempt}`}${ext}`);
    if (!["", ...SIDE_FILE_SUFFIXES].some((suffix) => existsSync(candidate + suffix))) return candidate;
  }
}
