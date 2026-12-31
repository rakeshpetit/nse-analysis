import type { ReactNode } from "react";
import { data, Form, Link, redirect } from "react-router";
import { getDb } from "../data.server";
import { formatDay, formatLocalTime, formatPercent, formatPrice, formatQuantity, formatRupees } from "../format";
import { Measure } from "../Measure";
import { notDoingIn, planBasis } from "../planPreparation.server";
import { planLabel, PlanWarnings, PLAN_SCOPE_LABELS } from "../PlanWarnings";
import { notFound, withPortfolio } from "../portfolioAccess.server";
import type { PlanAnswer, PortfolioFile } from "../portfolioFile.server";
import {
  comparePlan,
  purchasesNow,
  salesStillWaiting,
  tradeKey,
  tradesSince,
  type ComparedTrade,
  type PlanNote,
  type PlannedPurchase,
  type TradeKey,
} from "../rebalancePlan";
import { StrategyRules } from "../StrategyRules";
import { describeStrategy } from "../strategy";
import type { Route } from "./+types/portfolio-plan";
import styles from "./portfolio.module.css";
import tableStyles from "./table.module.css";

function findPlan(portfolio: PortfolioFile, id: string) {
  const plans = portfolio.plans();
  const index = plans.findIndex((p) => String(p.id) === id);
  if (index === -1) throw notFound();
  return { saved: plans[index]!, next: plans[index + 1] ?? null };
}

export function loader({ params }: Route.LoaderArgs) {
  return withPortfolio(async (portfolio) => {
    const { saved, next } = findPlan(portfolio, params.id);
    const { plan, answers } = saved;
    const { contents, performance } = await planBasis(getDb(), portfolio, new Date());
    const entered = tradesSince(plan, contents, next?.plan ?? null);
    const since = { entered, held: performance.held, notDoing: notDoingIn(saved) };
    const hasNewerData = performance.priceDate !== null && performance.priceDate > plan.dataDay;
    return {
      plan,
      madeText: formatLocalTime(plan.madeAt),
      rules: describeStrategy(plan.strategy),
      answers,
      compared: comparePlan(plan, entered),
      nextPlanId: next?.id ?? null,
      hasNewerData,
      salesWaiting: next ? [] : salesStillWaiting(plan, since),
      purchasesNow:
        next || hasNewerData
          ? null
          : purchasesNow(plan, { ...since, cashPaise: performance.cashPaise, valuePaise: performance.valuePaise }),
    };
  });
}

export async function action({ request, params }: Route.ActionArgs) {
  const form = await request.formData();
  return withPortfolio((portfolio) => {
    const { saved, next } = findPlan(portfolio, params.id);
    const entered = tradesSince(saved.plan, portfolio.entries().map((e) => e.content), next?.plan ?? null);
    const key = comparePlan(saved.plan, entered).find((c) => c.key === form.get("key"))?.key;
    if (!key) return data({ error: "That trade isn’t in this plan any more." }, { status: 400 });
    const answer = { reason: String(form.get("reason") ?? "").trim(), isNotDoing: form.get("isNotDoing") !== null };
    const result = portfolio.answerPlan(saved.id, key, answer);
    if ("refusal" in result) return data({ error: result.refusal }, { status: 409 });
    return redirect(`/portfolio/plans/${saved.id}`);
  });
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData ? `Plan of ${formatDay(loaderData.plan.dataDay)} · Portfolio` : "Not Found" }];
}

type LoaderData = Route.ComponentProps["loaderData"];

export default function PortfolioPlanPage({ loaderData, actionData }: Route.ComponentProps) {
  const { plan, madeText, rules, nextPlanId, salesWaiting } = loaderData;
  const { sales, trims, purchases, nextRanked } = plan;
  const listedKeys = new Set<TradeKey>([
    ...[...sales, ...trims].map((line) => tradeKey("sell", line.securityId)),
    ...[...purchases, ...nextRanked].map((line) => tradeKey("buy", line.securityId)),
  ]);
  const unplanned = loaderData.compared.filter((c) => !listedKeys.has(c.key));
  const answerCells = (key: TradeKey) => <AnswerCells page={loaderData} tradeOf={key} />;

  return (
    <main className="page wide">
      <p>
        <Link to="/portfolio/plans">← Rebalance Plans</Link>
      </p>
      <h1>Rebalance Plan</h1>
      <p>
        {planLabel(plan)}. Ranks and closes of <strong>{formatDay(plan.dataDay)}</strong>, made {madeText}. Nothing is
        sent to your broker.
      </p>
      {nextPlanId !== null && (
        <p>
          There is <Link to={`/portfolio/plans/${nextPlanId}`}>a later plan</Link>, so trades entered since count towards that
          one.
        </p>
      )}
      {actionData?.error && (
        <p className={styles.warning} role="alert">
          {actionData.error}
        </p>
      )}
      <PlanWarnings warnings={plan.warnings} />
      {salesWaiting.length > 0 && (
        <p>
          Still to be sold: <strong>{salesWaiting.map((s) => s.symbol).join(", ")}</strong>.
        </p>
      )}
      <dl className={styles.measures}>
        <Measure label="Portfolio value">{formatRupees(plan.value)}</Measure>
        <Measure label="Cash before">{formatRupees(plan.cashPaise / 100)}</Measure>
        <Measure label="Cash left after">{formatRupees(plan.cashLeft)}</Measure>
      </dl>
      <p className={styles.hint}>
        Amounts are at the last close. {plan.cashHeldBackPct}% of the cash is held back from the purchases for costs and price
        moves.
      </p>

      <Notes notes={plan.notes} />

      <h2>1. Sell</h2>
      <Lines
        lines={sales}
        side="sell"
        headings={["Why"]}
        cells={(s) => (
          <td>
            {s.reason}
            {s.isWaiting && " · called for by an earlier plan too"}
            {!s.tradedOnDataDay && " · didn’t trade that day, so the purchases don’t count on it"}
          </td>
        )}
        answerCells={answerCells}
      />
      {trims.length > 0 && (
        <>
          <h2>2. Trim</h2>
          <Lines
            lines={trims}
            side="sell"
            headings={["Share"]}
            cells={(t) => (
              <td>
                {formatPercent(t.shareBefore)} to {formatPercent(t.shareAfter)}
              </td>
            )}
            answerCells={answerCells}
          />
        </>
      )}
      <h2>{trims.length > 0 ? 3 : 2}. Buy</h2>
      <PurchasesLeft page={loaderData} />
      <Lines lines={purchases} side="buy" headings={["Rank"]} cells={(p) => <td>{p.rank}</td>} answerCells={answerCells} />

      {unplanned.length > 0 && (
        <>
          <h2>Traded without being in the plan</h2>
          <div className={tableStyles.scroll}>
            <table className={tableStyles.table}>
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th />
                  <EnteredHeadings />
                </tr>
              </thead>
              <tbody>
                {unplanned.map(({ key, symbol, side }) => (
                  <tr key={key} className={styles.row}>
                    <td>{symbol}</td>
                    <td>{side === "buy" ? "Bought" : "Sold"}</td>
                    {answerCells(key)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {nextRanked.length > 0 && (
        <>
          <h2>Next ranked</h2>
          <p className={styles.hint}>
            For when one can’t be bought. Tick “Won’t do” beside it, and the purchases are worked out again with the next one.
          </p>
          <Lines lines={nextRanked} side="buy" headings={["Rank"]} cells={(p) => <td>{p.rank}</td>} answerCells={answerCells} />
        </>
      )}

      <h2>Strategy used</h2>
      <StrategyRules rules={rules} />
    </main>
  );
}

function PurchasesLeft({ page: { purchasesNow: purchasesLeft, hasNewerData, nextPlanId } }: { page: LoaderData }) {
  if (hasNewerData && nextPlanId === null) {
    return (
      <p className={styles.hint}>
        There are newer prices than this plan’s. If a place is still empty, make a new plan for{" "}
        “{PLAN_SCOPE_LABELS.betweenRebalances}”.
      </p>
    );
  }
  if (!purchasesLeft) return null;
  if (purchasesLeft.emptyPlaces === 0) return <p>Every place is filled.</p>;
  return (
    <>
      <section className={styles.panel}>
        <h3 className={styles.panelHeading}>Left to buy now</h3>
        <p className={styles.hint}>
          Worked out again from what is held and the cash there is, at the plan’s closes. The planned sales are counted on until you enter one; after that, only those entered are.{" "}
          {formatRupees(purchasesLeft.cashLeft)} would be left.
        </p>
        {purchasesLeft.purchases.length === 0 ? (
          <p>Nothing: there isn’t enough cash, or none of the plan’s Securities is left to buy.</p>
        ) : (
          <PurchaseTable purchases={purchasesLeft.purchases} />
        )}
      </section>
      <h3>As planned</h3>
    </>
  );
}

function PurchaseTable({ purchases }: { purchases: PlannedPurchase[] }) {
  return (
    <div className={tableStyles.scroll}>
      <table className={tableStyles.table}>
        <thead>
          <tr>
            <th>Symbol</th>
            <th>Rank</th>
            <AmountHeadings />
          </tr>
        </thead>
        <tbody>
          {purchases.map((purchase) => (
            <tr key={purchase.securityId} className={styles.row}>
              <td title={purchase.name}>{purchase.symbol}</td>
              <td>{purchase.rank}</td>
              <AmountCells line={purchase} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Line = Pick<PlannedPurchase, "securityId" | "symbol" | "name" | "quantity" | "price" | "amount">;

function Lines<T extends Line>({ lines, side, headings, cells, answerCells }: {
  lines: T[];
  side: ComparedTrade["side"];
  headings: string[];
  cells: (line: T) => ReactNode;
  answerCells: (key: TradeKey) => ReactNode;
}) {
  if (lines.length === 0) return <p>Nothing.</p>;
  return (
    <div className={tableStyles.scroll}>
      <table className={tableStyles.table}>
        <thead>
          <tr>
            <th>Symbol</th>
            {headings.map((heading) => (
              <th key={heading}>{heading}</th>
            ))}
            <AmountHeadings />
            <EnteredHeadings />
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.securityId} className={styles.row}>
              <td title={line.name}>{line.symbol}</td>
              {cells(line)}
              <AmountCells line={line} />
              {answerCells(tradeKey(side, line.securityId))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AmountHeadings() {
  return ["Quantity", "Last close", "Amount"].map((heading) => (
    <th key={heading} className={tableStyles.num}>
      {heading}
    </th>
  ));
}

function AmountCells({ line: { quantity, price, amount } }: { line: Line }) {
  return (
    <>
      <td className={tableStyles.num}>{formatQuantity(quantity)}</td>
      <td className={tableStyles.num}>{formatPrice(price)}</td>
      <td className={tableStyles.num}>{formatRupees(amount)}</td>
    </>
  );
}

function EnteredHeadings() {
  return (
    <>
      <th className={tableStyles.num}>Entered</th>
      <th>Why it differs</th>
    </>
  );
}

function AnswerCells({ page: { compared, answers }, tradeOf }: { page: LoaderData; tradeOf: TradeKey }) {
  const { entered, isDifferent, canSkip, symbol } = compared.find((c) => c.key === tradeOf)!;
  const answer = answers.get(tradeOf);
  return (
    <>
      <td className={tableStyles.num}>
        {entered ? `${formatQuantity(entered.quantity)} at ${formatPrice(entered.valuePaise / 100 / entered.quantity)}` : "–"}
      </td>
      <td>{(isDifferent || !entered || answer) && <AnswerForm answer={answer} tradeOf={tradeOf} symbol={symbol} canSkip={canSkip} />}</td>
    </>
  );
}

function AnswerForm({ answer, tradeOf, symbol, canSkip }: {
  answer: PlanAnswer | undefined;
  tradeOf: TradeKey;
  symbol: string;
  canSkip: boolean;
}) {
  return (
    <Form method="post" preventScrollReset className={styles.answer}>
      <input type="hidden" name="key" value={tradeOf} />
      <input type="text" name="reason" aria-label={`Reason for ${symbol}`} placeholder="Optional" defaultValue={answer?.reason} />
      {canSkip && (
        <label>
          <input type="checkbox" name="isNotDoing" defaultChecked={answer?.isNotDoing} /> Won’t do
        </label>
      )}
      <button type="submit">Save</button>
    </Form>
  );
}

const SKIP_REASONS: Record<Extract<PlanNote, { kind: "skipped" }>["reason"], string> = {
  pastExitLimit: "already past an Exit Limit",
  locked: "locked",
  notTraded: "didn’t trade that day",
  tooDear: "one share costs more than a place’s money",
};

function Notes({ notes }: { notes: PlanNote[] }) {
  if (notes.length === 0) return null;
  return (
    <ul>
      {notes.map((note, i) => (
        <li key={i}>{noteText(note)}</li>
      ))}
    </ul>
  );
}

function noteText(note: PlanNote): string {
  switch (note.kind) {
    case "skipped":
      return `Passed over, ${SKIP_REASONS[note.reason]}: ${note.symbols.join(", ")}.`;
    case "placesEmpty":
      return `${note.count} ${note.count === 1 ? "place stays" : "places stay"} empty.`;
    case "saleCancelled":
      return `${note.symbol} no longer needs to be sold: it breaks no rule now.`;
    case "notJudged":
      return `${note.symbol} didn’t trade that day, so it couldn’t be judged and is kept.`;
    case "aboveTrimLimit":
      return `${note.symbol} stays above the Trim Limit: ${note.reason === "lastShare" ? "its last share is never trimmed" : "it didn’t trade that day"}.`;
  }
}
