import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../app/data.server";
import { SAVED_ROW_COUNT_HEADER } from "../app/portfolioExport";
import * as home from "../app/routes/home";
import * as portfolio from "../app/routes/portfolio";
import * as portfolioCsvRoute from "../app/routes/portfolio-csv";
import * as portfolioEntry from "../app/routes/portfolio-entry";
import * as portfolioExport from "../app/routes/portfolio-export";
import * as portfolioGains from "../app/routes/portfolio-gains";
import * as portfolioGainsCsv from "../app/routes/portfolio-gains-csv";
import * as portfolioImport from "../app/routes/portfolio-import";
import * as portfolioPlan from "../app/routes/portfolio-plan";
import * as portfolioPlans from "../app/routes/portfolio-plans";
import { createTestDb, seedBar, seedBenchmarkClose, seedCorporateAction, seedFactor, seedSymbolHistory, type TestDb } from "./testDb";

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

const downloadFile = () => portfolioExport.loader();
function confirmDownload(savedRowCount: string | null) {
  const fields: [string, string][] = savedRowCount === null ? [] : [["savedRowCount", savedRowCount]];
  return portfolioExport.action(requestArgs("/portfolio/export", {}, fields));
}
async function exportFile() {
  const response = await downloadFile();
  await confirmDownload(response.headers.get(SAVED_ROW_COUNT_HEADER));
  return response;
}
const downloadCsv = () => portfolioCsvRoute.loader();
const loadGains = () => portfolioGains.loader();
const downloadGainsCsv = () => portfolioGainsCsv.loader();
const loadImport = () => portfolioImport.loader();
function submitImport(bytes: BlobPart | null, fields: Record<string, string> = {}) {
  const body = new FormData();
  if (bytes !== null) body.set("file", new File([bytes], "portfolio.sqlite"));
  for (const [name, value] of Object.entries(fields)) body.set(name, value);
  const request = new Request("http://localhost/portfolio/import", { method: "POST", body });
  return portfolioImport.action({ request, params: {}, context: {}, url: new URL(request.url), pattern: "" } as never);
}
async function importFile(bytes: BlobPart) {
  const checked = await submitImport(bytes);
  if (!("incoming" in checked) || !checked.incoming) throw new Error("The file was refused");
  return submitImport(bytes, { confirmedSha256: checked.incoming.sha256 });
}

const TRADES: [string, string][] = [
  ["date", "2026-12-01"],
  ["side", "buy"],
  ["symbol", "INFY"],
  ["quantity", "10"],
  ["price", "100"],
  ["charge.stt", "1.05"],
];
async function withShownVersion(id: string, fields: [string, string][]): Promise<[string, string][]> {
  return [...fields, ["shownVersion", (await loadEntry(id)).shownVersion!]];
}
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
    expect(await statusOf(downloadFile)).toBe(404);
    expect(await statusOf(() => confirmDownload("1"))).toBe(404);
    expect(await statusOf(downloadCsv)).toBe(404);
    expect(await statusOf(loadGains)).toBe(404);
    expect(await statusOf(downloadGainsCsv)).toBe(404);
    expect(await statusOf(loadImport)).toBe(404);
    expect(await statusOf(() => submitImport("x"))).toBe(404);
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

    expect(await statusOf(async () => submitEntry("1", await withShownVersion("1", edited)))).toBe(302);
    expect(await load()).toMatchObject({ held: [{ quantity: 20 }] });
    expect((await loadEntry("1")).earlierVersions).toMatchObject([{ content: { trades: [{ quantity: 10 }] } }]);

    expect(await statusOf(async () => submitEntry("1", await withShownVersion("1", [["intent", "delete"]])))).toBe(302);
    expect(await load()).toMatchObject({ entries: [], held: [] });
  });

  it("is a 404 for an entry or kind that doesn't exist", async () => {
    expect(await statusOf(() => loadEntry("7"))).toBe(404);
    expect(await statusOf(() => loadEntry("x"))).toBe(404);
    expect(await statusOf(() => loadEntry("new", "?kind=x"))).toBe(404);
    expect(await statusOf(() => submitEntry("7", [["intent", "delete"]]))).toBe(404);
  });
});

describe("performance", () => {
  beforeEach(start);

  it("counts a Holding at cost, and says it has no close, until there are prices", async () => {
    await submitEntry("new", TRADES, "?kind=trades");

    expect(await load()).toMatchObject({ priceDate: null, held: [{ lastClose: null, valuePaise: 100_105 }], nav: null });
  });

  it("values Holdings at the latest close and moves the same money through the Nifty 50", async () => {
    await seedBar(t.writer, { id: "ID1", symbol: "INFY", date: "2026-12-30", close: 110 });
    await seedBenchmarkClose(t.writer, "2026-11-30", 200);
    await seedBenchmarkClose(t.writer, "2026-12-30", 220);
    await submitEntry("new", [["date", "2026-12-01"], ["direction", "added"], ["amount", "2000"]], "?kind=cash");
    await submitEntry("new", TRADES, "?kind=trades");

    expect(await load()).toMatchObject({
      priceDate: "2026-12-30",
      valuePaise: 209_895,
      profitPaise: 9_895,
      held: [{ symbol: "INFY", valuePaise: 110_000, gainPaise: 9_895 }],
      benchmark: { kind: "invested", valuePaise: 220_000 },
      nav: { days: ["2026-12-30"], latest: expect.closeTo(104.9475, 6), olderCloses: [] },
    });
  });
});

describe("Corporate Actions", () => {
  beforeAll(async () => {
    await seedSymbolHistory(t.writer, "ID2", [{ symbol: "SPLITCO" }]);
    await seedSymbolHistory(t.writer, "ID3", [{ symbol: "NEWCO" }]);
    await seedBar(t.writer, { id: "ID2", symbol: "SPLITCO", date: "2026-12-30", close: 60 });
    await seedCorporateAction(t.writer, { id: "ID2", symbol: "SPLITCO", exDate: "2026-12-10", type: "bonus", shareRatio: [2, 1] });
    await seedCorporateAction(t.writer, { id: "ID2", symbol: "SPLITCO", exDate: "2026-12-10", type: "demerger" });
    // Not yet gone ex on the latest day with prices.
    await seedCorporateAction(t.writer, { id: "ID2", symbol: "SPLITCO", exDate: "2026-12-31", type: "split", shareRatio: [5, 1] });
  });
  beforeEach(async () => {
    start();
    await submitEntry("new", TRADES.map(([name, value]) => [name, name === "symbol" ? "SPLITCO" : value]), "?kind=trades");
  });
  const BONUS: [string, string][] = [
    ["date", "2026-12-10"],
    ["symbol", "SPLITCO"],
    ["changeType", "bonus"],
    ["quantityAfter", "20"],
    ["shownHeld", "10"],
  ];
  const dismiss = (actionType: string) =>
    submitEntry("new", [["date", "2026-12-10"], ["symbol", "SPLITCO"], ["actionType", actionType]], "?kind=dismissedAction");

  it("are suggested, and change nothing until confirmed", async () => {
    expect(await load()).toMatchObject({
      held: [{ quantity: 10, costPaise: 100_105 }],
      pendingActions: [
        { type: "bonus", exDate: "2026-12-10", held: 10, suggestion: { quantityAfter: 20 }, description: "bonus in NSE's words" },
        { type: "demerger", suggestion: null },
      ],
    });

    expect(await statusOf(() => submitEntry("new", BONUS, "?kind=shareChange"))).toBe(302);

    expect(await load()).toMatchObject({
      cashPaise: -100_105,
      held: [{ quantity: 20, costPaise: 100_105, valuePaise: 120_000 }],
      pendingActions: [{ type: "demerger" }],
    });
  });

  it("aren't recorded a second time by another click", async () => {
    await submitEntry("new", BONUS, "?kind=shareChange");

    expect(await submitEntry("new", BONUS, "?kind=shareChange")).toMatchObject({ init: { status: 400 } });
    expect(await load()).toMatchObject({ held: [{ quantity: 20 }] });
  });

  it("don't come back once dismissed, until the dismissal is deleted", async () => {
    expect(await statusOf(() => dismiss("bonus"))).toBe(302);

    expect(await load()).toMatchObject({ held: [{ quantity: 10 }], pendingActions: [{ type: "demerger" }] });

    await submitEntry("2", await withShownVersion("2", [["intent", "delete"]]));
    expect(await load()).toMatchObject({ pendingActions: [{ type: "bonus" }, { type: "demerger" }] });
  });

  it("are pointed out when an earlier entry changes the shares they were recorded for", async () => {
    await submitEntry("new", BONUS, "?kind=shareChange");
    const edited = TRADES.map(([name, value]): [string, string] => [
      name,
      { symbol: "SPLITCO", quantity: "15" }[name] ?? value,
    ]);
    await submitEntry("1", await withShownVersion("1", edited));
    expect(await load()).toMatchObject({ held: [{ quantity: 30 }], outdatedActions: [{ held: 15 }] });
    expect(await loadEntry("2")).toMatchObject({ heldNow: 15 });

    const corrected = BONUS.filter(([name]) => name !== "shownHeld").map(([name, value]): [string, string] => [
      name,
      name === "quantityAfter" ? "30" : value,
    ]);
    await submitEntry("2", await withShownVersion("2", corrected));
    expect(await load()).toMatchObject({ held: [{ quantity: 30 }], outdatedActions: [] });
  });

  it("move part of the cost in a demerger entered by hand", async () => {
    const fields: [string, string][] = [
      ["date", "2026-12-10"],
      ["symbol", "SPLITCO"],
      ["receivedSymbol", "NEWCO"],
      ["quantityReceived", "4"],
      ["costMovedPct", "25"],
    ];
    expect(await statusOf(() => submitEntry("new", fields, "?kind=demerger"))).toBe(302);

    const page = await load();
    expect(page).toMatchObject({
      held: [
        { symbol: "SPLITCO", quantity: 10, costPaise: 75_079 },
        { symbol: "NEWCO", quantity: 4, costPaise: 25_026 },
      ],
      pendingActions: [{ type: "bonus" }],
    });
  });

  it("fill in the entry page from a suggestion", async () => {
    expect(await loadEntry("new", "?kind=shareChange&date=2026-12-10&symbol=SPLITCO&quantityAfter=20")).toMatchObject({
      kind: "shareChange",
      prefill: { date: "2026-12-10", symbol: "SPLITCO", quantityAfter: "20" },
    });
  });
});

describe("realised gains", () => {
  const sale = TRADES.map(([name, value]): [string, string] => [
    name,
    { date: "2026-12-15", side: "sell", quantity: "4", price: "110" }[name] ?? value,
  ]);

  it("are shown by financial year and downloaded as a CSV", async () => {
    start();
    await submitEntry("new", TRADES, "?kind=trades");
    await submitEntry("new", sale, "?kind=trades");

    expect(await loadGains()).toMatchObject({
      years: [{ financialYear: "2026-27", shortTermPaise: 4_000, longTermPaise: 0, gains: [{ symbol: "INFY", quantity: 4 }] }],
      symbolsToCheck: [],
    });
    const response = await downloadGainsCsv();
    expect(response.headers.get("Content-Disposition")).toMatch(/filename="portfolio-gains-[\d-]+\.csv"/);
    expect(await response.text()).toContain("2026-27,INFY,ID1,4,2026-12-01,2026-12-15,440.00,400.00,40.00,");
  });
});

describe("a dividend", () => {
  it("raises the profit and leaves the cash as it was", async () => {
    start();
    await submitEntry("new", TRADES, "?kind=trades");
    const before = await load();
    await submitEntry("new", [["date", "2026-12-20"], ["symbol", "INFY"], ["amount", "50"]], "?kind=dividend");

    const { cashPaise, profitPaise } = before as { cashPaise: number; profitPaise: number };
    expect(await load()).toMatchObject({ cashPaise, profitPaise: profitPaise + 5_000 });
  });
});

describe("backing up", () => {
  beforeEach(start);

  it("is asked for after an entry, and no longer after an export", async () => {
    expect(await load()).toMatchObject({ lastExportedText: null, hasUnexportedChanges: false });
    await submitEntry("new", TRADES, "?kind=trades");
    expect(await load()).toMatchObject({ lastExportedText: null, hasUnexportedChanges: true });

    await exportFile();

    expect(await load()).toMatchObject({
      lastExportedText: expect.stringMatching(/^\d{1,2} \w{3} \d{4}, \d{2}:\d{2}$/),
      hasUnexportedChanges: false,
    });
  });

  it("is still asked for when the download never arrived", async () => {
    await submitEntry("new", TRADES, "?kind=trades");

    await downloadFile();
    expect(await statusOf(() => confirmDownload(null))).toBe(400);

    expect(await load()).toMatchObject({ lastExportedText: null, hasUnexportedChanges: true });
  });

  it("downloads the file under a dated name", async () => {
    const response = await exportFile();

    expect(response.headers.get("Content-Disposition")).toMatch(
      /^attachment; filename="portfolio-\d{4}-\d{2}-\d{2}-\d{4}\.sqlite"$/,
    );
  });

  it("downloads the entries as CSV, which doesn't count as a backup", async () => {
    await submitEntry("new", TRADES, "?kind=trades");

    const response = await downloadCsv();

    expect(response.headers.get("Content-Disposition")).toMatch(/^attachment; filename="portfolio-[\d-]+\.csv"$/);
    expect(await response.text()).toContain("1,2026-12-01,Bought,INFY,ID1,10,100.00,1000.00,");
    expect(await load()).toMatchObject({ hasUnexportedChanges: true });
  });
});

describe("importing", () => {
  it("shows what both files hold and changes nothing until confirmed", async () => {
    start();
    await submitEntry("new", TRADES, "?kind=trades");
    const bytes = await (await exportFile()).arrayBuffer();
    await submitEntry("1", await withShownVersion("1", [["intent", "delete"]]));

    expect(await loadImport()).toEqual({ current: { entryCount: 0, latestDate: null } });
    expect(await submitImport(bytes)).toMatchObject({ incoming: { entryCount: 1, latestDate: "2026-12-01" } });
    expect(await load()).toMatchObject({ entries: [] });

    expect(await importFile(bytes)).toMatchObject({ imported: { setAside: expect.stringContaining("-replaced-") } });
    expect(await load()).toMatchObject({ entries: [{ id: 1 }], cashPaise: -100_105 });
  });

  it("asks again when the confirmed file isn't the one it showed", async () => {
    start();
    const bytes = await (await exportFile()).arrayBuffer();
    await submitEntry("new", TRADES, "?kind=trades");

    expect(await submitImport(bytes, { confirmedSha256: "of another file" })).toHaveProperty("incoming");
    expect(await load()).toMatchObject({ entries: [{ id: 1 }] });
  });

  it("starts a Portfolio from a file where there is none", async () => {
    start();
    const bytes = await (await exportFile()).arrayBuffer();
    rmSync(file);

    expect(await loadImport()).toEqual({ current: null });
    expect(await importFile(bytes)).toEqual({ imported: { setAside: null } });
    expect(await load()).toMatchObject({ entries: [] });
  });

  it("keeps an entry page opened before the import from changing the entry that now has its number", async () => {
    start();
    await submitEntry("new", TRADES, "?kind=trades");
    const bytes = await (await exportFile()).arrayBuffer();
    rmSync(file);
    start();
    await submitEntry("new", [["date", "2026-12-05"], ["direction", "added"], ["amount", "5"]], "?kind=cash");
    const edit = await withShownVersion("1", [["date", "2026-12-05"], ["direction", "added"], ["amount", "6"]]);
    const deletion = await withShownVersion("1", [["intent", "delete"]]);

    await importFile(bytes);

    for (const fields of [edit, deletion]) {
      expect(await submitEntry("1", fields)).toMatchObject({ init: { status: 409 } });
    }
    expect(await load()).toMatchObject({ entries: [{ id: 1, content: { kind: "trades" } }], cashPaise: -100_105 });
  });

  it("explains a refused file, and one that wasn't chosen", async () => {
    start();
    expect(await submitImport("Date,What")).toMatchObject({
      data: { error: "That file is not a Portfolio file" },
      init: { status: 400 },
    });
    expect(await submitImport(null)).toMatchObject({ data: { error: "Choose a file" }, init: { status: 400 } });
  });
});

describe("Rebalance Plans", () => {
  const LINK = "http://localhost/screens/low-volatility/backtest?stocks=2&exitRank=3";
  const loadPlans = () => portfolioPlans.loader();
  const submitPlans = (fields: Record<string, string>) =>
    portfolioPlans.action(requestArgs("/portfolio/plans", {}, Object.entries(fields)));
  const loadPlan = (id: string) => portfolioPlan.loader(requestArgs(`/portfolio/plans/${id}`, { id }));
  const answer = (id: string, fields: Record<string, string>) =>
    portfolioPlan.action(requestArgs(`/portfolio/plans/${id}`, { id }, Object.entries(fields)));
  const enterTrades = (date: string, ...rows: [string, string, string, string][]) =>
    submitEntry(
      "new",
      [
        ["date", date],
        ...rows.flatMap(([side, symbol, quantity, price]): [string, string][] => [
          ["side", side], ["symbol", symbol], ["quantity", quantity], ["price", price],
        ]),
      ],
      "?kind=trades",
    );
  const day = async (date: string, volatility: Record<string, number>) => {
    for (const [id, value] of Object.entries(volatility)) {
      await seedBar(t.writer, { id, date, close: 100 });
      await seedFactor(t.writer, { id, date, volatility: value });
    }
  };

  // After the other tests, as these prices are later than theirs.
  beforeAll(async () => {
    for (const id of ["PA", "PB", "PC", "PD"]) await seedSymbolHistory(t.writer, id, [{ symbol: id }]);
    await day("2026-12-30", { PA: 10, PB: 11, PC: 12, PD: 13 });
  });

  it("needs a Portfolio, a Strategy and a plan that exists", async () => {
    delete process.env.PORTFOLIO_FILE;
    await expect(loadPlans()).rejects.toMatchObject({ init: { status: 404 } });
    process.env.PORTFOLIO_FILE = file;
    start();
    expect(await submitPlans({ intent: "makePlan", scope: "rebalance" })).toMatchObject({ init: { status: 400 } });
    await expect(loadPlan("1")).rejects.toMatchObject({ init: { status: 404 } });
    await expect(loadPlan("x")).rejects.toMatchObject({ init: { status: 404 } });
  });

  it("explains a Strategy it can't take", async () => {
    start();
    const setStrategy = (link: string, effectiveFrom: string) => submitPlans({ intent: "setStrategy", link, effectiveFrom });
    expect(await setStrategy("nonsense", "2026-12-01")).toMatchObject({ init: { status: 400 } });
    expect(await setStrategy(LINK, "2999-01-01")).toMatchObject({ init: { status: 400 } });
    expect(await loadPlans()).toMatchObject({ strategies: [] });
  });

  it("goes from a first purchase to a Rebalance, comparing each plan with the trades entered", async () => {
    start();
    await submitEntry("new", [["date", "2026-12-01"], ["direction", "added"], ["amount", "10000"]], "?kind=cash");
    expect(await submitPlans({ intent: "setStrategy", link: LINK, effectiveFrom: "2026-12-01" })).toMatchObject({ status: 302 });
    expect(await loadPlans()).toMatchObject({ dataDay: "2026-12-30", strategies: [{ effectiveFrom: "2026-12-01" }] });

    const made = (await submitPlans({ intent: "makePlan", scope: "rebalance" })) as Response;
    expect(made.headers.get("Location")).toBe("/portfolio/plans/1");
    const first = await loadPlan("1");
    expect(first.plan).toMatchObject({
      isFirstPurchase: true,
      dataDay: "2026-12-30",
      sales: [],
      purchases: [{ symbol: "PA", quantity: 49 }, { symbol: "PB", quantity: 49 }],
      nextRanked: [{ symbol: "PC" }, { symbol: "PD" }],
    });

    // PB can't be bought, so PC takes its place.
    await answer("1", { key: "buy:PB", reason: "locked", isNotDoing: "on" });
    expect((await loadPlan("1")).purchasesNow!.purchases.map((p) => p.symbol)).toEqual(["PA", "PC"]);
    await answer("1", { key: "buy:PC", reason: "", isNotDoing: "on" });
    expect((await loadPlan("1")).purchasesNow!.purchases.map((p) => p.symbol)).toEqual(["PA", "PD"]);
    await answer("1", { key: "buy:PC", reason: "" });
    await enterTrades("2026-12-31", ["buy", "PA", "49", "100"], ["buy", "PC", "49", "100"]);
    expect(await loadPlan("1")).toMatchObject({
      compared: [
        { key: "buy:PA", isDifferent: false },
        { key: "buy:PB", entered: null },
        { key: "buy:PC", planned: 0, entered: { quantity: 49 } },
        { key: "buy:PD", planned: 0, entered: null, canSkip: true },
      ],
      purchasesNow: { purchases: [] },
    });
    expect((await loadPlan("1")).answers.get("buy:PB")).toEqual({ reason: "locked", isNotDoing: true });

    await day("2026-12-31", { PA: 40, PB: 11, PC: 12, PD: 13 });
    await submitPlans({ intent: "makePlan", scope: "rebalance" });
    expect(await loadPlan("2")).toMatchObject({
      plan: { sales: [{ symbol: "PA", quantity: 49, reason: "rank 4" }], purchases: [{ symbol: "PB" }] },
      salesWaiting: [{ symbol: "PA" }],
      compared: [{ key: "sell:PA", entered: null }, { key: "buy:PB", entered: null }, { key: "buy:PD", planned: 0 }],
    });
    expect(await loadPlans()).toMatchObject({ salesWaiting: [{ symbol: "PA" }] });

    // Later data puts PA back on top, which changes neither plan.
    const before = [(await loadPlan("1")).plan, (await loadPlan("2")).plan];
    await t.writer.query("UPDATE adjusted.screen_factor SET volatility_1y = 1 WHERE security_id = 'PA'");
    expect([(await loadPlan("1")).plan, (await loadPlan("2")).plan]).toEqual(before);
    expect((await loadPlan("1")).purchasesNow).toBeNull();

    await answer("2", { key: "sell:PA", reason: "keeping it", isNotDoing: "on" });
    expect(await loadPlans()).toMatchObject({ salesWaiting: [] });
    expect(await answer("2", { key: "sell:NONE", reason: "" })).toMatchObject({ init: { status: 400 } });
  });
});
