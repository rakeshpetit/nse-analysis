import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "../src/build";
import { START_DATE } from "../src/config";
import { load } from "../src/load";
import { review } from "../src/review";
import { FOREVER, FOREVER_AGO, planSecurities } from "../src/securities";
import { createTestDb, type TestDb } from "./testDb";

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures/reuse");
const referenceDir = path.join(fixtures, "reference");

let t: TestDb;
const scratch: string[] = [];
beforeAll(async () => {
  t = await createTestDb();
  await load(t.db, { filesDir: path.join(fixtures, "bars"), startDate: START_DATE });
});
afterAll(async () => {
  await t.drop();
  await Promise.all(scratch.map((d) => fs.rm(d, { recursive: true, force: true })));
});

async function reviewDirWith(...rows: string[]): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "nse-review-"));
  scratch.push(dir);
  await fs.writeFile(path.join(dir, "decisions.csv"), ["decision,item,symbol,date,factor,type,note", ...rows].join("\n") + "\n");
  return dir;
}

const buildWith = async (...rows: string[]) =>
  build(t.db, { startDate: START_DATE, referenceDir, reviewDir: await reviewDirWith(...rows), factorStartDate: "2024-10-01" });

const REUSED = "symbol_reused,break:REUSEDCO:2025-01-13,,,,,another company";

const itemsOf = async (symbol: string) =>
  (await review(t.db, { startDate: START_DATE, referenceDir })).filter((i) => i.symbol === symbol);

const query = async (sql: string, params: unknown[] = []) => (await t.db.query(sql, params)).rows;

describe("a Suspected Break after a long gap", () => {
  beforeAll(async () => {
    await buildWith();
  });

  it("is told apart from a price jump, and shows the gap", async () => {
    const [item] = await itemsOf("PAUSEDCO");
    expect(item!.id).toBe("break:PAUSEDCO:2025-01-13");
    expect(item!.kind).toBe("break_after_gap");
    expect(item!.summary).toContain("resumed trading on 2025-01-13 after 96 days");
    expect(item!.detail.join("\n")).toContain("96 days since the previous Daily Bar (2024-10-09)");
    expect(item!.detail.join("\n")).toContain("symbol_reused,break:PAUSEDCO:2025-01-13");
  });

  it("leaves a break on consecutive Trading Days as a price jump", async () => {
    const [item] = await itemsOf("SPIKECO");
    expect(item!.kind).toBe("suspected_break");
    expect(item!.summary).toContain("jumped on 2024-10-09");
    expect(item!.detail.join("\n")).not.toContain("days since");
  });
});

describe("symbol_reused", () => {
  beforeAll(async () => {
    await buildWith(REUSED);
  });

  const securityOn = async (date: string) =>
    (await query("SELECT security_id FROM core.daily_bar WHERE symbol = 'REUSEDCO' AND trade_date = $1", [date]))[0].security_id;

  it("starts a new Security from the date, which alone holds the symbol now", async () => {
    const [before, after] = [await securityOn("2024-10-09"), await securityOn("2025-01-13")];
    expect(after).not.toBe(before);
    expect(await securityOn("2025-01-15")).toBe(after);
    expect(
      await query(
        "SELECT security_id, from_date::text, to_date::text FROM core.security_symbol WHERE symbol = 'REUSEDCO' ORDER BY from_date",
      ),
    ).toEqual([
      { security_id: before, from_date: "-infinity", to_date: "2025-01-13" },
      { security_id: after, from_date: "2025-01-13", to_date: "infinity" },
    ]);
    expect(await query("SELECT security_id, name FROM core.security_name WHERE security_id = ANY($1)", [[before, after]])).toEqual([
      { security_id: after, name: "New Company Limited" },
    ]);
  });

  it("leaves no break to review", async () => {
    expect(await itemsOf("REUSEDCO")).toEqual([]);
  });

  it("keeps the new company's Corporate Actions off the old company's prices", async () => {
    const rows = await query("SELECT close::float8 AS close FROM adjusted.daily_bar WHERE symbol = 'REUSEDCO' ORDER BY trade_date");
    expect(rows.map((r) => r.close)).toEqual([5, 5, 100, 100, 100]);
  });

  it("gives the two companies separate Factor histories", async () => {
    const rows = await query(
      `SELECT count(*)::int AS days, in_universe FROM adjusted.screen_factor
       WHERE symbol = 'REUSEDCO' GROUP BY security_id, in_universe ORDER BY min(trade_date)`,
    );
    expect(rows).toEqual([
      { days: 2, in_universe: false },
      { days: 3, in_universe: true },
    ]);
  });

  it("gives the same Securities on every build", async () => {
    const before = await query("SELECT * FROM core.security_symbol ORDER BY security_id, from_date");
    await buildWith(REUSED);
    expect(await query("SELECT * FROM core.security_symbol ORDER BY security_id, from_date")).toEqual(before);
  });

  it("accepts a symbol and date instead of an item ID", async () => {
    await buildWith("symbol_reused,,REUSEDCO,2025-01-13,,,");
    expect(await itemsOf("REUSEDCO")).toEqual([]);
  });

  it.each(["2024-10-08", "2025-02-01"])("fails when there are no Daily Bars on both sides of %s", async (date) => {
    await expect(buildWith(`symbol_reused,,REUSEDCO,${date},,,`)).rejects.toThrow(/row 2: REUSEDCO has no Daily Bars on both sides/);
  });

  it("fails for a symbol with no Daily Bars", async () => {
    await expect(buildWith("symbol_reused,,NOSUCHCO,2025-01-13,,,")).rejects.toThrow(/row 2: NOSUCHCO has no Daily Bars/);
  });
});

describe("planSecurities with a reused symbol", () => {
  it("lets a later rename move the new company only", () => {
    const holdings = planSecurities(
      ["A", "B"],
      [{ oldSymbol: "A", newSymbol: "B", effective: "2025-06-01" }],
      [{ symbol: "A", date: "2025-01-01" }],
    );
    const [first, second] = holdings.filter((h) => h.symbol === "A");
    expect(first).toMatchObject({ from: FOREVER_AGO, to: "2025-01-01" });
    expect(second).toMatchObject({ from: "2025-01-01", to: "2025-06-01" });
    expect(holdings.find((h) => h.symbol === "B" && h.securityId === second!.securityId)).toMatchObject({ to: FOREVER });
  });

  it("takes only the symbol from a company that renamed away on the same day", () => {
    const changes = [{ oldSymbol: "A", newSymbol: "B", effective: "2025-01-01" }];
    const holdings = planSecurities(["A", "B"], changes, [{ symbol: "A", date: "2025-01-01" }]);
    const old = holdings.find((h) => h.symbol === "A" && h.from === FOREVER_AGO)!;
    expect(holdings.filter((h) => h.securityId === old.securityId).map((h) => `${h.symbol} ${h.to}`)).toEqual([
      "A 2025-01-01",
      `B ${FOREVER}`,
    ]);
    expect(holdings.find((h) => h.symbol === "A" && h.from === "2025-01-01")!.securityId).not.toBe(old.securityId);
  });
});
