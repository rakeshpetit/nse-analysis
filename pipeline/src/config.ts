import path from "node:path";
import { fileURLToPath } from "node:url";

/** Trading Days before this date are out of scope (ADR 0007). */
export const START_DATE = "2019-10-01";

/** The first Trading Day that gets Factors (ADR 0005). A Backtest can start the Trading Day after. */
export const FACTOR_START_DATE = "2020-12-31";

/** Where PR Archives live under the Raw Files directory. */
export const PR_DIR = "pr";

/** Replaced files that did not come from NSE as they are, under the Raw Files directory. Never read. */
export const LEGACY_DIR = "legacy";

/** The Index Closes name of the Benchmark, matched whole and ignoring case. */
export const BENCHMARK_INDEX_NAME = "Nifty 50";

/** The least time between two NSE requests. */
export const NSE_REQUEST_GAP_MS = 2000;

/**
 * A day-over-day Adjusted Price move bigger than this fraction (0.2 = 20%) with no
 * Corporate Action to explain it is a Suspected Break. Override with JUMP_THRESHOLD.
 */
export const JUMP_THRESHOLD = Number(process.env.JUMP_THRESHOLD ?? "0.2");
if (!(JUMP_THRESHOLD > 0)) {
  throw new Error(`JUMP_THRESHOLD must be a positive number such as 0.2, got "${process.env.JUMP_THRESHOLD}"`);
}

/** In rupees. One step is a move of over 20% in a share below Rs 0.25, so it is no sign of a missed Corporate Action. */
export const PRICE_STEP = 0.05;

/** Unit splits an ETF makes without NSE listing them (pipeline/README.md, "Review queue"). */
export const UNLISTED_SPLIT_RATIOS = [2, 5, 10, 100];

/** How far, as a fraction of the ratio, previous close ÷ open may be from it and still suggest that split. */
export const SPLIT_RATIO_TOLERANCE = 0.08;

/**
 * More calendar days than this between a Security's Daily Bars means it stopped trading (or left
 * EQ and BE) and resumed; exchange holidays never add up to it.
 */
export const RESUMED_TRADING_GAP_DAYS = 14;

/** Ends the symbol of a rights-entitlement ticker (`SILGO-RE`, `BHANDA-RE2`), as a regex for Postgres and JavaScript. */
export const RIGHTS_ENTITLEMENT_SYMBOL_PATTERN = "-RE[0-9]*$";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** Directory holding the Raw Files. Override with FILES_DIR. */
export const FILES_DIR = process.env.FILES_DIR ?? path.join(repoRoot, "files");

/** Directory holding Reference Snapshots and Action Interpretations. Override with REFERENCE_DIR. */
export const REFERENCE_DIR = process.env.REFERENCE_DIR ?? path.join(repoRoot, "reference");

/** Directory holding the git-tracked `decisions.csv` (Review Decisions). Override with REVIEW_DIR. */
export const REVIEW_DIR = process.env.REVIEW_DIR ?? path.join(repoRoot, "review");

export const MIGRATIONS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../migrations",
);

/** The Google Chrome that `fetch` drives. Override with CHROME_PATH. */
export const CHROME_PATH = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
