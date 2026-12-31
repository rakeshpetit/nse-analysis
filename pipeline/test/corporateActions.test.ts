import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "../src/build";
import { START_DATE } from "../src/config";
import { load } from "../src/load";
import { createTestDb, type TestDb } from "./testDb";

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

let t: TestDb;
const scratch: string[] = [];
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.drop();
  await Promise.all(scratch.map((d) => fs.rm(d, { recursive: true, force: true })));
});

async function buildFrom(filesDir: string, referenceDir: string, decisions: string[] = []) {
  const reviewDir = await fs.mkdtemp(path.join(os.tmpdir(), "nse-review-"));
  scratch.push(reviewDir);
  await fs.writeFile(
    path.join(reviewDir, "decisions.csv"),
    ["decision,item,symbol,date,factor,type,note", ...decisions].join("\n") + "\n",
  );
  await t.db.query("TRUNCATE staged.bhavcopy_row");
  await load(t.db, { filesDir: path.join(fixtures, filesDir), startDate: START_DATE });
  await build(t.db, { startDate: START_DATE, referenceDir: path.join(fixtures, referenceDir), reviewDir });
}

const actionsOf = async (symbol: string) =>
  (
    await t.db.query<{ line: string }>(
      `SELECT concat_ws(' | ', ex_date, type, coalesce(share_ratio_num || '/' || share_ratio_den, 'no ratio'), description) AS line
       FROM adjusted.corporate_action WHERE symbol = $1 ORDER BY ex_date, type DESC`,
      [symbol],
    )
  ).rows.map((r) => r.line);

describe("adjusted.corporate_action", () => {
  it("keeps a split and a bonus on one ex-date apart, each with its share ratio", async () => {
    await buildFrom("adjust", "reference");

    expect(await actionsOf("BAJFINANCE")).toEqual([
      "2025-06-16 | split | 2/1 | Face Value Split (Sub-Division) - From Rs 2/- Per Share To Rs 1/- Per Share",
      "2025-06-16 | bonus | 5/1 | Bonus 4:1",
    ]);
  });

  it("has a consolidation, and leaves out what doesn't change the shares or has no interpretation", async () => {
    await buildFrom("adjust", "reference");

    expect(await actionsOf("CONSOLCO")).toEqual([
      "2024-10-30 | consolidation | 1/10 | Face Value Consolidation - From Re 1/- Per Share To Rs 10/- Per Share",
    ]);
    expect(await actionsOf("NOPRICE")).toEqual([]);
    expect(await actionsOf("UNKNOWNCO")).toEqual([]);
  });

  it("never has a share ratio for a rights issue, even beside a bonus or when it has no factor", async () => {
    await buildFrom("rights/bars", "rights/reference");

    expect(await actionsOf("RIGHTBON")).toEqual([
      "2024-10-28 | rights | no ratio | Rights 1:4 @ Premium Rs 90/-",
      "2024-10-28 | bonus | 2/1 | Bonus 1:1",
    ]);
    expect(await actionsOf("RIGHTNEW")).toEqual(["2024-10-28 | rights | no ratio | Rights 1:2 @ Premium Rs 40/-"]);
  });

  it.each([
    ["unconfirmed", []],
    ["confirmed", ["confirm_demerger,,SIEMENS,2025-04-07,,,"]],
  ])("has an %s demerger, without a share ratio", async (_name, decisions) => {
    await buildFrom("demerger/bars", "demerger/reference", decisions);

    expect(await actionsOf("SIEMENS")).toEqual(["2025-04-07 | demerger | no ratio | Demerger"]);
  });

  it("still has a rights issue or demerger whose factor was rejected, once if it was replaced", async () => {
    await buildFrom("demerger/bars", "demerger/reference", ["reject_action,,SIEMENS,2025-04-07,,,Factor of about 1"]);
    expect(await actionsOf("SIEMENS")).toEqual(["2025-04-07 | demerger | no ratio | Demerger"]);

    await buildFrom("rights/bars", "rights/reference", [
      "reject_action,,RIGHTA,2024-10-28,,,",
      "add_action,,RIGHTA,2024-10-28,1.27,rights,Observed factor",
    ]);
    expect(await actionsOf("RIGHTA")).toEqual(["2024-10-28 | rights | no ratio | Observed factor"]);
  });

  it("has an action a person added, by its type, and not one they rejected", async () => {
    await buildFrom("adjust", "reference", [
      "reject_action,,RELIANCE,2024-10-28,,,",
      "add_action,,RELIANCE,2024-10-28,3/2,bonus,Bonus 1:2 in fact",
      "add_action,,BAJFINANCE,2025-06-16,1.27,rights,",
    ]);

    expect(await actionsOf("RELIANCE")).toEqual(["2024-10-28 | bonus | 3/2 | Bonus 1:2 in fact"]);
    expect(await actionsOf("BAJFINANCE")).toContain("2025-06-16 | rights | no ratio | Added by a Review Decision");
  });
});
