import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createPortfolioFile, openPortfolioFile } from "../app/portfolioFile.server";
import { checkImport } from "../app/portfolioImport.server";
import { makePlan } from "../app/rebalancePlan";
import { cash, createVersion1File, idOf, strategyFor } from "./portfolioFixtures";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "nse-portfolio-test-"));
  file = path.join(dir, "portfolio.sqlite");
});
afterEach(() => rmSync(dir, { recursive: true }));

const LINK = "/screens/sharpe-momentum/backtest";
const plan = (dataDay = "2026-11-30") =>
  makePlan({
    strategy: strategyFor(LINK), scope: "rebalance", dataDay, madeAt: `${dataDay}T14:00:00.000Z`, warnings: [],
    cashPaise: 100_000, cashHeldBackPct: 1, tradesBefore: [], holdings: [], closes: new Map([["id_A", 10]]),
    rankingDay: { ranking: [{ securityId: "id_A", symbol: "A", name: "A" }], pastExitLimit: new Set(), standings: new Map() },
  });

it("keeps every Strategy, the one in effect last", () => {
  createPortfolioFile(file);
  using portfolio = openPortfolioFile(file)!;
  expect(portfolio.strategies()).toEqual([]);
  portfolio.addStrategy("2026-12-01", strategyFor(LINK));
  portfolio.addStrategy("2026-12-01", strategyFor(`${LINK}?stocks=15`));
  portfolio.addStrategy("2026-11-01", strategyFor(`${LINK}?stocks=10`));

  expect(portfolio.strategies().map((s) => [s.effectiveFrom, s.strategy.stockCount])).toEqual([
    ["2026-11-01", 10],
    ["2026-12-01", 20],
    ["2026-12-01", 15],
  ]);
});

it("gives a plan back exactly as it was saved, with the latest answers", () => {
  createPortfolioFile(file);
  const saved = plan();
  let id: number;
  {
    using portfolio = openPortfolioFile(file)!;
    id = idOf(portfolio.addPlan(saved));
    portfolio.addPlan(plan("2026-12-31"));
    portfolio.answerPlan(id, "buy:id_A", { reason: "locked", isNotDoing: true });
    portfolio.answerPlan(id, "buy:id_A", { reason: "locked all day", isNotDoing: false });
  }
  using portfolio = openPortfolioFile(file)!;
  const plans = portfolio.plans();
  expect(plans.map((p) => p.plan.dataDay)).toEqual(["2026-11-30", "2026-12-31"]);
  expect(plans[0]).toEqual({
    id, plan: saved, answers: new Map([["buy:id_A", { reason: "locked all day", isNotDoing: false }]]),
  });
  expect(plans[1]!.answers).toEqual(new Map());
});

it("asks for a new export after a Strategy, a plan or an answer", () => {
  createPortfolioFile(file);
  using portfolio = openPortfolioFile(file)!;
  const exported = () => {
    const { savedRowCount } = portfolio.exportCopy(new Date());
    portfolio.recordExport(new Date(), savedRowCount);
  };
  const steps = [
    () => portfolio.addStrategy("2026-12-01", strategyFor(LINK)),
    () => portfolio.addPlan(plan()),
    () => portfolio.answerPlan(1, "buy:id_A", { reason: "", isNotDoing: true }),
  ];
  for (const step of steps) {
    step();
    expect(portfolio.exportState().hasUnexportedChanges).toBe(true);
    exported();
    expect(portfolio.exportState().hasUnexportedChanges).toBe(false);
  }
});

it("is in an export that is imported, and can be added to an older file", () => {
  createVersion1File(file, [cash("2026-12-01", 100)]);
  using portfolio = openPortfolioFile(file)!;
  portfolio.addStrategy("2026-12-01", strategyFor(LINK));
  portfolio.addPlan(plan());

  const checked = checkImport(portfolio.exportCopy(new Date()).bytes);
  if ("refusal" in checked) throw new Error(checked.refusal);
  const copy = path.join(dir, "copy.sqlite");
  writeFileSync(copy, checked.bytes);
  using imported = openPortfolioFile(copy)!;
  expect(imported.strategies()).toHaveLength(1);
  expect(imported.plans()).toEqual(portfolio.plans());
});
