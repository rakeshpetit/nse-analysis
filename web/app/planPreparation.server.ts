import { backtestMarket, closesOn, corporateActions, factorDays, portfolioMarket, type Db } from "./data.server";
import { pendingActions } from "./pendingActions";
import type { PortfolioFile, SavedPlan } from "./portfolioFile.server";
import { firstCashDate, ownedSecurityIds, portfolioPerformance } from "./portfolioPerformance";
import { workOutPortfolio, type EntryContent } from "./portfolio";
import {
  CASH_HELD_BACK_PCT,
  makePlan,
  planWarnings,
  salesStillWaiting,
  tradesSince,
  tradeTotals,
  type PlannedSale,
  type PlanScope,
  type PlanWarning,
  type RebalancePlan,
} from "./rebalancePlan";
import type { Strategy } from "./strategy";

/** Everything a plan starts from except the Strategy. */
export interface PlanBasis {
  contents: EntryContent[];
  performance: ReturnType<typeof portfolioPerformance>;
  /** The Trading Day of both the ranks and the prices; null when there is none. */
  dataDay: string | null;
  warningsFor(scope: PlanScope): PlanWarning[];
}

export async function planBasis(db: Db, portfolio: PortfolioFile, now: Date): Promise<PlanBasis> {
  const contents = portfolio.entries().map((e) => e.content);
  const securityIds = ownedSecurityIds(contents);
  const [market, actions, [latestRankingDay]] = await Promise.all([
    portfolioMarket(db, securityIds, firstCashDate(contents)),
    corporateActions(db, securityIds),
    factorDays(db),
  ]);
  const performance = portfolioPerformance(contents, market);
  const dataDay = market.priceDate !== null && market.priceDate === latestRankingDay ? latestRankingDay : null;
  const waitingActionSymbols = pendingActions(contents, actions).map((a) => a.symbol);
  return {
    contents,
    performance,
    dataDay,
    warningsFor: (scope) =>
      dataDay === null
        ? []
        : planWarnings({
            now,
            dataDay,
            scope,
            hasHoldings: performance.held.length > 0,
            waitingActionSymbols,
            cashPaise: performance.cashPaise,
          }),
  };
}

export const notDoingIn = ({ answers }: SavedPlan) =>
  new Set([...answers].flatMap(([key, answer]) => (answer.isNotDoing ? [key] : [])));

/** Those of the latest plan, as each plan lists again what the one before it left waiting. */
export function salesWaitingNow(contents: EntryContent[], plans: SavedPlan[]): PlannedSale[] {
  const latest = plans.at(-1);
  if (!latest) return [];
  return salesStillWaiting(latest.plan, {
    entered: tradesSince(latest.plan, contents, null),
    held: workOutPortfolio(contents).held,
    notDoing: notDoingIn(latest),
  });
}

export async function preparePlan(
  db: Db,
  { contents, performance, warningsFor }: PlanBasis,
  { strategy, scope, dataDay, plans, now }: { strategy: Strategy; scope: PlanScope; dataDay: string; plans: SavedPlan[]; now: Date },
): Promise<RebalancePlan> {
  const waiting = new Map(salesWaitingNow(contents, plans).map((s) => [s.securityId, s.reason]));
  const { held, cashPaise } = performance;
  const [rankingDay, closes] = await Promise.all([
    backtestMarket(db, strategy.screen, strategy.exitLimits).rankingDay(dataDay, held.map((h) => h.securityId)),
    closesOn(db, dataDay),
  ]);
  return makePlan({
    madeAt: now.toISOString(),
    dataDay,
    scope,
    strategy,
    warnings: warningsFor(scope),
    cashPaise,
    cashHeldBackPct: CASH_HELD_BACK_PCT,
    tradesBefore: tradeTotals(contents),
    holdings: held.map(({ securityId, symbol, name, quantity, valuePaise, lastClose }) => ({
      securityId,
      symbol,
      name,
      quantity,
      price: valuePaise / 100 / quantity,
      lastTradedOn: lastClose?.date ?? null,
      waitingSaleReason: waiting.get(securityId) ?? null,
    })),
    rankingDay,
    closes,
  });
}
