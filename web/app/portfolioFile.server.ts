import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { formatDay } from "./format";
import { corporateActionLabel, workOutPortfolio, type EntryContent } from "./portfolio";
import type { RebalancePlan, TradeKey } from "./rebalancePlan";
import type { Strategy } from "./strategy";

/** Marks a SQLite file as a Portfolio: "NSEP" in ASCII. */
const APPLICATION_ID = 0x4e534550;
/** Files exist at every schema version, so only add to the end. */
const SCHEMA_UPGRADES = [
  `PRAGMA application_id = ${APPLICATION_ID};
   -- Rows are only ever added: an entry's highest version is the current one.
   CREATE TABLE entry_version (
     entry_id INTEGER NOT NULL,
     version INTEGER NOT NULL,
     recorded_at TEXT NOT NULL,
     content TEXT CHECK (json_valid(content)), -- NULL when the entry was deleted
     PRIMARY KEY (entry_id, version)
   ) STRICT;`,
  `CREATE TABLE export (
     exported_at TEXT NOT NULL,
     entry_version_count INTEGER NOT NULL -- rows of every table in the exported copy, which were once only of this one
   ) STRICT;`,
  // Only new kinds of entry (#0061), which an app that doesn't know them must refuse to open.
  "",
  `-- Rows are only ever added to these too.
   CREATE TABLE strategy (
     id INTEGER PRIMARY KEY,
     effective_from TEXT NOT NULL,
     recorded_at TEXT NOT NULL,
     content TEXT NOT NULL CHECK (json_valid(content))
   ) STRICT;
   CREATE TABLE rebalance_plan (
     id INTEGER PRIMARY KEY,
     content TEXT NOT NULL CHECK (json_valid(content))
   ) STRICT;
   -- What the owner said about one trade of a plan: the last row is the current answer.
   CREATE TABLE plan_answer (
     id INTEGER PRIMARY KEY,
     plan_id INTEGER NOT NULL REFERENCES rebalance_plan (id),
     trade_key TEXT NOT NULL,
     recorded_at TEXT NOT NULL,
     reason TEXT NOT NULL,
     is_not_doing INTEGER NOT NULL
   ) STRICT;`,
];
const SCHEMA_VERSION = SCHEMA_UPGRADES.length;

export interface Entry {
  id: number;
  content: EntryContent;
}

export interface EntryVersion {
  recordedAt: string;
  /** Null for a deletion. */
  content: EntryContent | null;
}

export interface SavedStrategy {
  id: number;
  /** YYYY-MM-DD. */
  effectiveFrom: string;
  strategy: Strategy;
}

export interface PlanAnswer {
  /** Empty when none was given. */
  reason: string;
  /** The planned sale or purchase won't be made. */
  isNotDoing: boolean;
}

export interface SavedPlan {
  id: number;
  plan: RebalancePlan;
  answers: Map<TradeKey, PlanAnswer>;
}

export interface ExportState {
  /** Null if it never was. */
  lastExportedAt: string | null;
  /** Whether anything has been added, changed or deleted since. */
  hasUnexportedChanges: boolean;
}

/** `refusal` says why nothing was saved. */
export type SaveResult = { id: number } | { refusal: string };

/** `problem` completes a sentence that starts with the file, such as "is damaged". */
export class PortfolioFileError extends Error {
  readonly problem: string;

  constructor(file: string, problem: string) {
    super(`${file} ${problem}`);
    this.problem = problem;
  }
}

/** Where this copy of the app keeps its Portfolio; null where it must not have one (ADR 0008). */
export function portfolioPath(): string | null {
  return process.env.PORTFOLIO_FILE || null;
}

export function createPortfolioFile(file: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  closeSync(openSync(file, "wx", 0o600));
  try {
    const db = connect(file);
    try {
      upgradeSchema(db);
    } finally {
      db.close();
    }
  } catch (error) {
    rmSync(file);
    throw error;
  }
}

/** Null when no file is there, which may mean it was lost, so nothing is created. */
export function openPortfolioFile(file: string): PortfolioFile | null {
  if (!statSync(file, { throwIfNoEntry: false })) return null;
  return namingDamage(file, () => {
    const db = connect(file);
    try {
      const version = pragma(db, "user_version");
      if (pragma(db, "application_id") !== APPLICATION_ID || version < 1) {
        throw new PortfolioFileError(file, "is not a Portfolio file");
      }
      if (version > SCHEMA_VERSION) {
        throw new PortfolioFileError(
          file,
          `has schema version ${version}, from a newer version of this app: this one reads up to ${SCHEMA_VERSION}`,
        );
      }
      if (version < SCHEMA_VERSION) upgradeSchema(db);
      return new PortfolioFile(db, file);
    } catch (error) {
      db.close();
      throw error;
    }
  });
}

/** Keeps every other connection from writing until it is closed. Null for a file SQLite can't read. */
export function lockPortfolioFile(file: string): DatabaseSync | null {
  const db = connect(file);
  try {
    // Takes in whatever a WAL or journal beside the file still holds.
    db.exec("PRAGMA journal_mode = DELETE");
    db.exec("BEGIN IMMEDIATE");
    return db;
  } catch (error) {
    db.close();
    if (damageIn(error) !== null) return null;
    throw error;
  }
}

/** SQLite's result codes for a file it can read but not make sense of: https://sqlite.org/rescode.html */
const SQLITE_ERROR = 1;
const SQLITE_CORRUPT = 11;
const SQLITE_NOTADB = 26;

function damageIn(error: unknown): string | null {
  const { errcode } = error as { errcode?: number };
  if (errcode === undefined) return null;
  // The low byte is the primary code; the rest gives more detail.
  switch (errcode & 0xff) {
    case SQLITE_NOTADB:
      return "is not a Portfolio file";
    case SQLITE_CORRUPT:
    case SQLITE_ERROR: // Such as a missing table.
      return "is damaged";
    default:
      return null;
  }
}

export function namingDamage<T>(file: string, read: () => T): T {
  try {
    return read();
  } catch (error) {
    const damage = damageIn(error);
    if (damage === null) throw error;
    throw new PortfolioFileError(file, damage);
  }
}

function connect(file: string): DatabaseSync {
  const url = pathToFileURL(path.resolve(file));
  // SQLite would otherwise create a file that has just gone missing.
  url.searchParams.set("mode", "rw");
  return new DatabaseSync(url, { timeout: 5_000 });
}

function pragma(db: DatabaseSync, name: "application_id" | "user_version"): number {
  return db.prepare(`PRAGMA ${name}`).get()![name] as number;
}

function upgradeSchema(db: DatabaseSync): void {
  inTransaction(db, () => {
    for (const sql of SCHEMA_UPGRADES.slice(pragma(db, "user_version"))) db.exec(sql);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
}

function inTransaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = run();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

export function inTemporaryDirectory<T>(run: (dir: string) => T): T {
  const dir = mkdtempSync(path.join(tmpdir(), "nse-portfolio-"));
  try {
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

interface VersionRow {
  entry_id: number;
  recorded_at: string;
  content: string | null;
}

function readContent(row: VersionRow): EntryContent | null {
  return row.content === null ? null : (JSON.parse(row.content) as EntryContent);
}

function inodeOf(file: string): bigint | undefined {
  return statSync(file, { bigint: true, throwIfNoEntry: false })?.ino;
}

/** One open Portfolio. Every save keeps the versions before it, and one that can't be right, such as selling more than is held, is refused. */
export class PortfolioFile {
  readonly #db: DatabaseSync;
  readonly #file: string;
  readonly #inode: bigint;

  constructor(db: DatabaseSync, file: string) {
    this.#db = db;
    this.#file = file;
    this.#inode = inodeOf(file)!;
  }

  close(): void {
    this.#db.close();
  }

  [Symbol.dispose](): void {
    this.close();
  }

  /** Every entry that hasn't been deleted, in the order they were first made. */
  entries(): Entry[] {
    const rows = this.#db
      .prepare(
        `SELECT entry_id, recorded_at, content FROM entry_version AS v
         WHERE version = (SELECT max(version) FROM entry_version WHERE entry_id = v.entry_id)
         ORDER BY entry_id`,
      )
      .all() as unknown as VersionRow[];
    return rows.flatMap((row) => {
      const content = readContent(row);
      return content === null ? [] : [{ id: row.entry_id, content }];
    });
  }

  entry(id: number): Entry | null {
    const content = this.versions(id).at(-1)?.content;
    return content ? { id, content } : null;
  }

  /** Oldest first, ending with the current one, or with the deletion. */
  versions(id: number): EntryVersion[] {
    const rows = this.#db
      .prepare("SELECT entry_id, recorded_at, content FROM entry_version WHERE entry_id = ? ORDER BY version")
      .all(id) as unknown as VersionRow[];
    return rows.map((row) => ({ recordedAt: row.recorded_at, content: readContent(row) }));
  }

  add(content: EntryContent): SaveResult {
    return this.#save(null, content);
  }

  edit(id: number, content: EntryContent): SaveResult {
    return this.#save(id, content);
  }

  delete(id: number): SaveResult {
    return this.#save(id, null);
  }

  /** In the order they take effect, so the last is the current one. */
  strategies(): SavedStrategy[] {
    const rows = this.#db
      .prepare("SELECT id, effective_from, content FROM strategy ORDER BY effective_from, id")
      .all() as unknown as { id: number; effective_from: string; content: string }[];
    return rows.map((row) => ({
      id: row.id,
      effectiveFrom: row.effective_from,
      strategy: JSON.parse(row.content) as Strategy,
    }));
  }

  addStrategy(effectiveFrom: string, strategy: Strategy): SaveResult {
    return this.#write(
      () =>
        this.#db
          .prepare("INSERT INTO strategy (effective_from, recorded_at, content) VALUES (?, ?, ?) RETURNING id")
          .get(effectiveFrom, new Date().toISOString(), JSON.stringify(strategy)) as { id: number },
    );
  }

  /** In the order they were made. */
  plans(): SavedPlan[] {
    const rows = this.#db.prepare("SELECT id, content FROM rebalance_plan ORDER BY id").all() as unknown as {
      id: number;
      content: string;
    }[];
    const answers = this.#db
      .prepare("SELECT plan_id, trade_key, reason, is_not_doing FROM plan_answer ORDER BY id")
      .all() as unknown as { plan_id: number; trade_key: TradeKey; reason: string; is_not_doing: number }[];
    return rows.map(({ id, content }) => ({
      id,
      plan: JSON.parse(content) as RebalancePlan,
      answers: new Map(
        answers
          .filter((a) => a.plan_id === id)
          .map((a) => [a.trade_key, { reason: a.reason, isNotDoing: a.is_not_doing === 1 }]),
      ),
    }));
  }

  addPlan(plan: RebalancePlan): SaveResult {
    return this.#write(
      () =>
        this.#db.prepare("INSERT INTO rebalance_plan (content) VALUES (?) RETURNING id").get(JSON.stringify(plan)) as {
          id: number;
        },
    );
  }

  answerPlan(planId: number, key: TradeKey, { reason, isNotDoing }: PlanAnswer): SaveResult {
    return this.#write(
      () =>
        this.#db
          .prepare(
            `INSERT INTO plan_answer (plan_id, trade_key, recorded_at, reason, is_not_doing)
             VALUES (?, ?, ?, ?, ?) RETURNING id`,
          )
          .get(planId, key, new Date().toISOString(), reason, isNotDoing ? 1 : 0) as { id: number },
    );
  }

  exportState(): ExportState {
    const last = this.#db
      .prepare("SELECT exported_at, entry_version_count FROM export ORDER BY rowid DESC LIMIT 1")
      .get() as { exported_at: string; entry_version_count: number } | undefined;
    return {
      lastExportedAt: last?.exported_at ?? null,
      hasUnexportedChanges: this.#savedRowCount() > (last?.entry_version_count ?? 0),
    };
  }

  /** A complete copy, which says it was exported. This file only says so after `recordExport`, once the copy is safely away. */
  exportCopy(now: Date): { bytes: Uint8Array<ArrayBuffer>; savedRowCount: number } {
    return inTemporaryDirectory((dir) => {
      const copyFile = path.join(dir, "export.sqlite");
      this.#copyTo(copyFile);
      let savedRowCount: number;
      {
        using copy = openPortfolioFile(copyFile)!;
        savedRowCount = copy.#savedRowCount();
        copy.recordExport(now, savedRowCount);
      }
      return { bytes: new Uint8Array(readFileSync(copyFile)), savedRowCount };
    });
  }

  /** A complete copy in SQLite's default journal mode. Throws a PortfolioFileError if anything in the file is damaged. */
  checkedCopy(): Uint8Array<ArrayBuffer> {
    return namingDamage(this.#file, () => {
      const problems = this.#db.prepare("PRAGMA integrity_check").all();
      if (problems[0]?.integrity_check !== "ok") throw new PortfolioFileError(this.#file, "is damaged");
      return inTemporaryDirectory((dir) => {
        const copyFile = path.join(dir, "copy.sqlite");
        this.#copyTo(copyFile);
        return new Uint8Array(readFileSync(copyFile));
      });
    });
  }

  #copyTo(copyFile: string): void {
    this.#db.prepare("VACUUM INTO ?").run(copyFile);
  }

  /** `savedRowCount` is the exported copy's, as more may have been saved since it was made. */
  recordExport(now: Date, savedRowCount: number): void {
    if (savedRowCount > this.#savedRowCount()) throw new Error("That export isn’t of this Portfolio");
    this.#db
      .prepare("INSERT INTO export (exported_at, entry_version_count) VALUES (?, ?)")
      .run(now.toISOString(), savedRowCount);
  }

  #savedRowCount(): number {
    const { count } = this.#db
      .prepare(
        `SELECT (SELECT count(*) FROM entry_version) + (SELECT count(*) FROM strategy)
              + (SELECT count(*) FROM rebalance_plan) + (SELECT count(*) FROM plan_answer) AS count`,
      )
      .get() as { count: number };
    return count;
  }

  #write(insert: () => SaveResult): SaveResult {
    return inTransaction(this.#db, () => {
      // An import has replaced the file since it was opened, so this would be saved in the one set aside.
      if (inodeOf(this.#file) !== this.#inode) {
        return { refusal: "Another Portfolio was imported just now, so this wasn’t saved" };
      }
      return insert();
    });
  }

  #save(existingId: number | null, content: EntryContent | null): SaveResult {
    return this.#write(() => {
      if (existingId !== null && !this.entry(existingId)) throw new Error(`No entry ${existingId}`);
      const others = this.entries().filter((e) => e.id !== existingId);
      const refusal = refusalOf([...others.map((e) => e.content), ...(content ? [content] : [])]);
      if (refusal !== null) return { refusal };
      return this.#db
        .prepare(
          `INSERT INTO entry_version (entry_id, version, recorded_at, content)
           SELECT target.id, (SELECT count(*) + 1 FROM entry_version WHERE entry_id = target.id), ?, ?
           FROM (SELECT coalesce(?, (SELECT coalesce(max(entry_id), 0) + 1 FROM entry_version)) AS id) AS target
           RETURNING entry_id AS id`,
        )
        .get(new Date().toISOString(), content && JSON.stringify(content), existingId) as { id: number };
    });
  }
}

function refusalOf(contents: EntryContent[]): string | null {
  const { invalidActions, oversales } = workOutPortfolio(contents);
  const [invalidAction] = invalidActions;
  if (invalidAction) {
    const { content, problem } = invalidAction;
    const { symbol } = content.security;
    const type = corporateActionLabel(content.kind === "demerger" ? "demerger" : content.changeType).toLowerCase();
    switch (problem) {
      case "notHeld":
        return `No ${symbol} were held before ${formatDay(content.date)}, the ex-date of its ${type}`;
      case "recordedTwice":
        return `The ${type} of ${symbol} on ${formatDay(content.date)} is already recorded`;
      case "allCostMoved":
        return `The demergers of ${symbol} on ${formatDay(content.date)} would leave it no cost: they must move less than 100% together`;
    }
  }
  const [oversale] = oversales;
  if (!oversale) return null;
  const { sold, symbol, date, available } = oversale;
  const hint = available > 0 ? ". If a split or bonus gave you more, record that first" : "";
  return `${sold} ${symbol} sold on ${formatDay(date)}, but only ${available} held${hint}`;
}
