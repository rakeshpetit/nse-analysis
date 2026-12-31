import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDb, securityIdOn, securitySymbols } from "../app/data.server";
import { createTestDb, seedName, seedSymbolHistory, type TestDb } from "./testDb";

let t: TestDb;
let db: ReturnType<typeof openDb>;
beforeAll(async () => {
  t = await createTestDb();
  db = openDb(t.url);
  await seedSymbolHistory(t.writer, "ID1", [
    { symbol: "OLD", to: "2026-11-10" },
    { symbol: "NEW", from: "2026-11-10" },
  ]);
  await seedName(t.writer, "ID1", "Renamed Limited");
  await seedSymbolHistory(t.writer, "ID2", [{ symbol: "ABC" }]);
});
afterAll(async () => {
  await db.end();
  await t.drop();
});

describe("securitySymbols", () => {
  it("lists every symbol, past ones too, with the company's name", async () => {
    expect(await securitySymbols(db)).toEqual([
      { symbol: "ABC", name: "ABC" },
      { symbol: "NEW", name: "Renamed Limited" },
      { symbol: "OLD", name: "Renamed Limited" },
    ]);
  });
});

describe("securityIdOn", () => {
  it("finds a Security by the symbol it had on the date", async () => {
    expect(await securityIdOn(db, "OLD", "2026-11-09")).toBe("ID1");
    expect(await securityIdOn(db, "NEW", "2026-11-10")).toBe("ID1");
  });

  it("finds nothing for a symbol not in use on the date", async () => {
    expect(await securityIdOn(db, "NEW", "2026-11-09")).toBeNull();
    expect(await securityIdOn(db, "OLD", "2026-11-10")).toBeNull();
    expect(await securityIdOn(db, "NOPE", "2026-11-10")).toBeNull();
  });
});
