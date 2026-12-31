import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../app/data.server";
import * as home from "../app/routes/home";
import * as portfolio from "../app/routes/portfolio";
import * as portfolioEntry from "../app/routes/portfolio-entry";
import { createTestDb, seedSymbolHistory, type TestDb } from "./testDb";

let t: TestDb;
const originalEnv = { DATABASE_URL: process.env.DATABASE_URL, PORTFOLIO_FILE: process.env.PORTFOLIO_FILE };
beforeAll(async () => {
  t = await createTestDb();
  process.env.DATABASE_URL = t.url;
  await seedSymbolHistory(t.writer, "ID1", [{ symbol: "INFY" }]);
});
afterAll(async () => {
  await getDb().end();
  await t.drop();
  for (const [name, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "nse-portfolio-test-"));
  file = path.join(dir, "portfolio.sqlite");
  process.env.PORTFOLIO_FILE = file;
});
afterEach(() => rmSync(dir, { recursive: true }));

function requestArgs(url: string, params: Record<string, string>, fields?: [string, string][]) {
  const body = new URLSearchParams(fields);
  const request = new Request(`http://localhost${url}`, fields && { method: "POST", body });
  return { request, params, context: {}, url: new URL(request.url), pattern: "" } as never;
}
const start = () => portfolio.action();
const load = () => portfolio.loader();
const loadEntry = (id: string, search = "") =>
  portfolioEntry.loader(requestArgs(`/portfolio/entries/${id}${search}`, { id }));
const submitEntry = (id: string, fields: [string, string][], search = "") =>
  portfolioEntry.action(requestArgs(`/portfolio/entries/${id}${search}`, { id }, fields));

const TRADES: [string, string][] = [
  ["date", "2026-12-01"],
  ["side", "buy"],
  ["symbol", "INFY"],
  ["quantity", "10"],
  ["price", "100"],
  ["charge.stt", "1.05"],
];
/** What the loader or action threw or returned as a status. */
async function statusOf(run: () => unknown): Promise<number | undefined> {
  const result = await (async () => run())().catch((thrown: unknown) => thrown);
  const { init, status } = result as { init?: { status?: number }; status?: number };
  return init?.status ?? status;
}

describe("without PORTFOLIO_FILE", () => {
  beforeEach(() => {
    delete process.env.PORTFOLIO_FILE;
  });

  it("is a 404 for every page and every post", async () => {
    expect(await statusOf(load)).toBe(404);
    expect(await statusOf(start)).toBe(404);
    expect(await statusOf(() => loadEntry("new", "?kind=cash"))).toBe(404);
    expect(await statusOf(() => submitEntry("new", TRADES, "?kind=trades"))).toBe(404);
  });

  it("counts an empty path as none", async () => {
    process.env.PORTFOLIO_FILE = "";
    expect(await statusOf(load)).toBe(404);
  });

  it("isn't linked from the home page", async () => {
    expect((await home.loader()).hasPortfolio).toBe(false);
  });
});

describe("with a path to a missing file", () => {
  it("offers to start a Portfolio, and creates nothing until asked", async () => {
    expect(await load()).toEqual({ missingFile: file });
    expect(await statusOf(() => loadEntry("new", "?kind=cash"))).toBe(302);
    expect(await statusOf(() => submitEntry("new", TRADES, "?kind=trades"))).toBe(302);
    expect(existsSync(file)).toBe(false);

    expect(await statusOf(start)).toBe(302);

    expect(await load()).toMatchObject({ missingFile: null, entries: [], cashPaise: 0 });
  });

  it("is linked from the home page", async () => {
    expect((await home.loader()).hasPortfolio).toBe(true);
  });
});

describe("entries", () => {
  beforeEach(start);

  it("saves a day's trades and shows what they add up to, below zero cash included", async () => {
    expect(await statusOf(() => submitEntry("new", TRADES, "?kind=trades"))).toBe(302);

    expect(await load()).toMatchObject({
      cashPaise: -100_105,
      held: [{ securityId: "ID1", symbol: "INFY", quantity: 10 }],
      cashByDate: new Map([["2026-12-01", -100_105]]),
      entries: [{ id: 1 }],
    });
  });

  it("are kept when a Portfolio is started again", async () => {
    await submitEntry("new", TRADES, "?kind=trades");

    expect(await statusOf(start)).toBe(302);

    expect(await load()).toMatchObject({ entries: [{ id: 1 }] });
  });

  it("explains a refused sale and saves nothing", async () => {
    const sale = TRADES.map(([name, value]): [string, string] => [name, name === "side" ? "sell" : value]);

    expect(await submitEntry("new", sale, "?kind=trades")).toMatchObject({
      data: { errors: ["10 INFY sold on 1 Dec 2026, but only 0 held"] },
      init: { status: 400 },
    });
    expect(await load()).toMatchObject({ entries: [] });
  });

  it("edits and deletes an entry, and shows its earlier versions", async () => {
    await submitEntry("new", TRADES, "?kind=trades");
    const edited = TRADES.map(([name, value]): [string, string] => [name, name === "quantity" ? "20" : value]);

    expect(await statusOf(() => submitEntry("1", edited))).toBe(302);
    expect(await load()).toMatchObject({ held: [{ quantity: 20 }] });
    expect((await loadEntry("1")).earlierVersions).toMatchObject([{ content: { trades: [{ quantity: 10 }] } }]);

    expect(await statusOf(() => submitEntry("1", [["intent", "delete"]]))).toBe(302);
    expect(await load()).toMatchObject({ entries: [], held: [] });
  });

  it("is a 404 for an entry or kind that doesn't exist", async () => {
    expect(await statusOf(() => loadEntry("7"))).toBe(404);
    expect(await statusOf(() => loadEntry("x"))).toBe(404);
    expect(await statusOf(() => loadEntry("new", "?kind=x"))).toBe(404);
    expect(await statusOf(() => submitEntry("7", [["intent", "delete"]]))).toBe(404);
  });
});
