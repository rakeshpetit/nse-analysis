import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const adminUrl = process.env.TEST_ADMIN_URL ?? "postgres://localhost/postgres";
const migrationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../pipeline/migrations",
);

export interface TestDb {
  /** Superuser-ish connection for seeding; the code under test never gets this. */
  writer: pg.Pool;
  url: string;
  drop(): Promise<void>;
}

/** A fresh throwaway database migrated with the pipeline's own migrations. */
export async function createTestDb(): Promise<TestDb> {
  const name = `nse_web_test_${randomBytes(4).toString("hex")}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();

  const u = new URL(adminUrl);
  u.pathname = `/${name}`;
  const url = u.toString();
  const writer = new pg.Pool({ connectionString: url });

  const files = (await fs.readdir(migrationsDir)).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
  for (const file of files) {
    await writer.query(await fs.readFile(path.join(migrationsDir, file), "utf8"));
  }

  return {
    writer,
    url,
    async drop() {
      await writer.end();
      const c = new pg.Client({ connectionString: adminUrl });
      await c.connect();
      await c.query(`DROP DATABASE ${name}`);
      await c.end();
    },
  };
}

export interface SeedBar {
  /** Security ID; also used as the symbol unless `symbol` is given. */
  id: string;
  symbol?: string;
  date: string;
  /** Unadjusted close. */
  close: number;
  /** Adjusted close and previous close, if different from the unadjusted ones. */
  adjClose?: number;
  adjPrevClose?: number;
  /** Unadjusted and Adjusted traded quantity; default 1. */
  qty?: number;
  adjQty?: number;
}

/** Inserts a Daily Bar into core.daily_bar and adjusted.daily_bar (and the Security, if new). */
export async function seedBar(db: pg.Pool, bar: SeedBar): Promise<void> {
  const symbol = bar.symbol ?? bar.id;
  const adjClose = bar.adjClose ?? bar.close;
  const adjPrev = bar.adjPrevClose ?? bar.close;
  await db.query("INSERT INTO core.security (security_id) VALUES ($1) ON CONFLICT DO NOTHING", [bar.id]);
  await db.query(
    `INSERT INTO core.daily_bar (security_id, symbol, trade_date, series, prev_close, open, high, low, last, close, traded_qty, turnover_lacs, trades)
     VALUES ($1, $2, $3, 'EQ', $4, $4, $4, $4, $4, $4, $5, 1, 1)`,
    [bar.id, symbol, bar.date, bar.close, bar.qty ?? 1],
  );
  await db.query(
    `INSERT INTO adjusted.daily_bar (security_id, symbol, trade_date, series, factor, prev_close, open, high, low, last, close, traded_qty, turnover_lacs, trades)
     VALUES ($1, $2, $3, 'EQ', 1, $4, $5, $5, $5, $5, $5, $6, 1, 1)`,
    [bar.id, symbol, bar.date, adjPrev, adjClose, bar.adjQty ?? bar.qty ?? 1],
  );
}

export async function seedIssueSize(
  db: pg.Pool,
  id: string,
  date: string,
  issueSize: number,
  symbol = id,
): Promise<void> {
  await db.query("INSERT INTO core.security (security_id) VALUES ($1) ON CONFLICT DO NOTHING", [id]);
  await db.query(
    `INSERT INTO core.issue_size (security_id, symbol, trade_date, series, issue_size, file_market_cap)
     VALUES ($1, $2, $3, 'EQ', $4, 0)`,
    [id, symbol, date, issueSize],
  );
}

/** Records the symbols a Security has traded under. `to` is exclusive; omit for the current one. */
export async function seedSymbolHistory(
  db: pg.Pool,
  id: string,
  history: { symbol: string; from?: string; to?: string }[],
): Promise<void> {
  await db.query("INSERT INTO core.security (security_id) VALUES ($1) ON CONFLICT DO NOTHING", [id]);
  for (const h of history) {
    await db.query(
      `INSERT INTO core.security_symbol (security_id, symbol, from_date, to_date)
       VALUES ($1, $2, COALESCE($3::date, '-infinity'), COALESCE($4::date, 'infinity'))`,
      [id, h.symbol, h.from ?? null, h.to ?? null],
    );
  }
}

/** Records a Security's current name. */
export async function seedName(db: pg.Pool, id: string, name: string): Promise<void> {
  await db.query("INSERT INTO core.security (security_id) VALUES ($1) ON CONFLICT DO NOTHING", [id]);
  await db.query("INSERT INTO core.security_name (security_id, name) VALUES ($1, $2)", [id, name]);
}

export interface SeedFactor {
  id: string;
  date: string;
  symbol?: string;
  series?: string;
  /** Adjusted close. The other defaults pass every Screen filter against it. */
  close?: number;
  inUniverse?: boolean;
  absoluteReturn?: number | null;
  volatility?: number | null;
  volatility9m?: number | null;
  volatility6m?: number | null;
  positiveDays?: number | null;
  sharpeReturn?: number | null;
  sharpeReturn9m?: number | null;
  sharpeReturn6m?: number | null;
  beta?: number | null;
  beta9m?: number | null;
  beta6m?: number | null;
  ma20?: number | null;
  ma50?: number | null;
  ma100?: number | null;
  ma200?: number | null;
  high52w?: number | null;
  medianTurnover?: number | null;
  averagedSharpeReturn?: number | null;
  circuitHits?: number | null;
}

export async function seedFactor(db: pg.Pool, factor: SeedFactor): Promise<void> {
  const f = {
    symbol: factor.id,
    series: "EQ",
    close: 100,
    inUniverse: true,
    absoluteReturn: 20,
    volatility: 10,
    volatility9m: 10,
    volatility6m: 10,
    positiveDays: 55,
    sharpeReturn: 2,
    sharpeReturn9m: 2,
    sharpeReturn6m: 2,
    beta: 1,
    beta9m: 1,
    beta6m: 1,
    ma20: 90,
    ma50: 90,
    ma100: 90,
    ma200: 90,
    high52w: 110,
    medianTurnover: 20_000_000,
    averagedSharpeReturn: 2,
    circuitHits: 0,
    ...factor,
  };
  await db.query(
    `INSERT INTO adjusted.screen_factor (security_id, symbol, trade_date, series, close, in_universe,
       absolute_return_1y, volatility_1y, sharpe_return_1y, beta_1y, ma_200, high_52w, median_turnover_1y,
       averaged_sharpe_return, circuit_hits_1y, ma_20, ma_50, ma_100, positive_days_1y,
       sharpe_return_9m, sharpe_return_6m, volatility_9m, volatility_6m, beta_9m, beta_6m)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19,
       $20, $21, $22, $23, $24, $25)`,
    [f.id, f.symbol, f.date, f.series, f.close, f.inUniverse, f.absoluteReturn, f.volatility,
     f.sharpeReturn, f.beta, f.ma200, f.high52w, f.medianTurnover,
     f.averagedSharpeReturn, f.circuitHits, f.ma20, f.ma50, f.ma100, f.positiveDays,
     f.sharpeReturn9m, f.sharpeReturn6m, f.volatility9m, f.volatility6m, f.beta9m, f.beta6m],
  );
}

export async function seedBenchmarkClose(db: pg.Pool, date: string, close: number): Promise<void> {
  await db.query("INSERT INTO core.benchmark_close (trade_date, close) VALUES ($1, $2)", [date, close]);
}

/** `shareRatio` is shares held after and before; none for a rights issue or demerger. */
export async function seedCorporateAction(
  db: pg.Pool,
  { id, symbol = id, exDate, type, shareRatio }: { id: string; symbol?: string; exDate: string; type: string; shareRatio?: [number, number] },
): Promise<void> {
  await db.query(
    `INSERT INTO adjusted.corporate_action (security_id, symbol, ex_date, type, description, share_ratio_num, share_ratio_den)
     VALUES ($1, $2, $3, $4, $4 || ' in NSE''s words', $5, $6)`,
    [id, symbol, exDate, type, shareRatio?.[0] ?? null, shareRatio?.[1] ?? null],
  );
}
