import { closeSync, mkdirSync, openSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { formatDay } from "./format";
import { workOutPortfolio, type EntryContent } from "./portfolio";

/** Marks a SQLite file as a Portfolio: "NSEP" in ASCII. */
const APPLICATION_ID = 0x4e534550;
const SCHEMA_VERSION = 1;

export interface Entry {
  id: number;
  content: EntryContent;
}

export interface EntryVersion {
  recordedAt: string;
  /** Null for a deletion. */
  content: EntryContent | null;
}

/** `refusal` says why nothing was saved. */
export type SaveResult = { id: number } | { refusal: string };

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
      db.exec(`
        BEGIN;
        PRAGMA application_id = ${APPLICATION_ID};
        PRAGMA user_version = ${SCHEMA_VERSION};
        -- Rows are only ever added: an entry's highest version is the current one.
        CREATE TABLE entry_version (
          entry_id INTEGER NOT NULL,
          version INTEGER NOT NULL,
          recorded_at TEXT NOT NULL,
          content TEXT CHECK (json_valid(content)), -- NULL when the entry was deleted
          PRIMARY KEY (entry_id, version)
        ) STRICT;
        COMMIT;
      `);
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
  const db = connect(file);
  try {
    if (pragma(db, "application_id") !== APPLICATION_ID) throw new Error(`${file} is not a Portfolio file`);
    const version = pragma(db, "user_version");
    if (version !== SCHEMA_VERSION) {
      throw new Error(`${file} has schema version ${version}, but this app reads version ${SCHEMA_VERSION}`);
    }
  } catch (error) {
    db.close();
    throw error;
  }
  return new PortfolioFile(db);
}

function connect(file: string): DatabaseSync {
  const url = pathToFileURL(path.resolve(file));
  // SQLite would otherwise create a file that has just gone missing.
  url.searchParams.set("mode", "rw");
  return new DatabaseSync(url, { timeout: 5_000 });
}

function pragma(db: DatabaseSync, name: "application_id" | "user_version"): unknown {
  return db.prepare(`PRAGMA ${name}`).get()![name];
}

interface VersionRow {
  entry_id: number;
  recorded_at: string;
  content: string | null;
}

function readContent(row: VersionRow): EntryContent | null {
  return row.content === null ? null : (JSON.parse(row.content) as EntryContent);
}

/** One open Portfolio. Every save keeps the versions before it, and one that oversells is refused. */
export class PortfolioFile {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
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

  #save(existingId: number | null, content: EntryContent | null): SaveResult {
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      if (existingId !== null && !this.entry(existingId)) throw new Error(`No entry ${existingId}`);
      const others = this.entries().filter((e) => e.id !== existingId);
      const refusal = refusalOf([...others.map((e) => e.content), ...(content ? [content] : [])]);
      if (refusal !== null) {
        this.#db.exec("ROLLBACK");
        return { refusal };
      }
      const { id } = this.#db
        .prepare(
          `INSERT INTO entry_version (entry_id, version, recorded_at, content)
           SELECT target.id, (SELECT count(*) + 1 FROM entry_version WHERE entry_id = target.id), ?, ?
           FROM (SELECT coalesce(?, (SELECT coalesce(max(entry_id), 0) + 1 FROM entry_version)) AS id) AS target
           RETURNING entry_id AS id`,
        )
        .get(new Date().toISOString(), content && JSON.stringify(content), existingId) as { id: number };
      this.#db.exec("COMMIT");
      return { id };
    } catch (error) {
      if (this.#db.isTransaction) this.#db.exec("ROLLBACK");
      throw error;
    }
  }
}

function refusalOf(contents: EntryContent[]): string | null {
  const [oversale] = workOutPortfolio(contents).oversales;
  if (!oversale) return null;
  const { sold, symbol, date, available } = oversale;
  return `${sold} ${symbol} sold on ${formatDay(date)}, but only ${available} held`;
}
