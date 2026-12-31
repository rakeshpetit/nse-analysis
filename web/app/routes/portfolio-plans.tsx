import { data, Form, Link, redirect } from "react-router";
import { getDb } from "../data.server";
import { isCalendarDate, todayInIndia } from "../dates";
import { formatDay, formatLocalTime } from "../format";
import { withPortfolio } from "../portfolioAccess.server";
import { planBasis, preparePlan, salesWaitingNow } from "../planPreparation.server";
import { PLAN_SCOPES, type PlanScope } from "../rebalancePlan";
import { planLabel, PlanWarnings, PLAN_SCOPE_LABELS } from "../PlanWarnings";
import { StrategyRules } from "../StrategyRules";
import { describeStrategy, parseStrategyLink } from "../strategy";
import type { Route } from "./+types/portfolio-plans";
import styles from "./portfolio.module.css";
import tableStyles from "./table.module.css";

export function loader() {
  return withPortfolio(async (portfolio) => {
    const { contents, performance, dataDay, warningsFor } = await planBasis(getDb(), portfolio, new Date());
    const plans = portfolio.plans();
    return {
      today: todayInIndia(),
      dataDay,
      hasHoldings: performance.held.length > 0,
      warnings: warningsFor("rebalance"),
      strategies: portfolio.strategies().map(({ id, effectiveFrom, strategy }) => ({
        id,
        effectiveFrom,
        backtestPath: strategy.backtestPath,
        rules: describeStrategy(strategy),
      })),
      salesWaiting: salesWaitingNow(contents, plans),
      plans: plans.map(({ id, plan }) => ({
        id,
        dataDay: plan.dataDay,
        madeText: formatLocalTime(plan.madeAt),
        label: planLabel(plan),
        saleCount: plan.sales.length,
        trimCount: plan.trims.length,
        purchaseCount: plan.purchases.length,
      })),
    };
  });
}

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const refuse = (intent: "setStrategy" | "makePlan", errors: string[]) => data({ intent, errors }, { status: 400 });

  return withPortfolio(async (portfolio) => {
    if (form.get("intent") === "setStrategy") {
      const effectiveFrom = String(form.get("effectiveFrom") ?? "");
      if (!isCalendarDate(effectiveFrom) || effectiveFrom > todayInIndia()) {
        return refuse("setStrategy", ["The date it takes effect must be today or earlier."]);
      }
      const parsed = parseStrategyLink(String(form.get("link") ?? ""));
      if ("errors" in parsed) return refuse("setStrategy", parsed.errors);
      const saved = portfolio.addStrategy(effectiveFrom, parsed.strategy);
      return "refusal" in saved ? refuse("setStrategy", [saved.refusal]) : redirect("/portfolio/plans");
    }

    const scope = PLAN_SCOPES.find((s) => s === form.get("scope"));
    if (!scope) return refuse("makePlan", ["Choose what the plan is for."]);
    const strategy = portfolio.strategies().at(-1)?.strategy;
    if (!strategy) return refuse("makePlan", ["Set a Strategy first."]);
    const db = getDb();
    const now = new Date();
    const basis = await planBasis(db, portfolio, now);
    const { dataDay } = basis;
    if (dataDay === null) return refuse("makePlan", ["The latest prices have no ranks. Run yarn daily first."]);
    const plan = await preparePlan(db, basis, { strategy, scope, dataDay, plans: portfolio.plans(), now });
    const saved = portfolio.addPlan(plan);
    return "refusal" in saved ? refuse("makePlan", [saved.refusal]) : redirect(`/portfolio/plans/${saved.id}`);
  });
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData ? "Rebalance Plans · Portfolio" : "Not Found" }];
}

export default function PortfolioPlansPage({ loaderData, actionData }: Route.ComponentProps) {
  const { strategies, plans, salesWaiting } = loaderData;
  const current = strategies.at(-1);
  const errorsOf = (intent: string) => (actionData?.intent === intent ? actionData.errors : []);
  return (
    <main className="page wide">
      <p>
        <Link to="/portfolio">← Portfolio</Link>
      </p>
      <h1>Rebalance Plans</h1>
      {salesWaiting.length > 0 && (
        <p className={styles.warning}>
          Still to be sold: {salesWaiting.map((s) => s.symbol).join(", ")}. Enter each sale once it is made, or say in{" "}
          <Link to={`/portfolio/plans/${plans.at(-1)!.id}`}>the latest plan</Link> that you won’t make it.
        </p>
      )}
      {current && <MakePlan page={loaderData} errors={errorsOf("makePlan")} />}
      <h2>Strategy</h2>
      {current ? <SavedStrategyRules strategy={current} /> : <p>None yet. A plan needs one.</p>}
      <SetStrategy today={loaderData.today} isFirst={!current} errors={errorsOf("setStrategy")} />
      {strategies.length > 1 && (
        <details>
          <summary>Earlier Strategies ({strategies.length - 1})</summary>
          {strategies
            .slice(0, -1)
            .reverse()
            .map((strategy) => (
              <SavedStrategyRules key={strategy.id} strategy={strategy} />
            ))}
        </details>
      )}
      <h2>Plans</h2>
      {plans.length === 0 ? <p>None yet.</p> : <Plans plans={plans} />}
    </main>
  );
}

type LoaderData = Route.ComponentProps["loaderData"];

function Errors({ errors }: { errors: string[] }) {
  if (errors.length === 0) return null;
  return (
    <ul className={styles.errors} role="alert">
      {errors.map((error) => (
        <li key={error}>{error}</li>
      ))}
    </ul>
  );
}

const PLAN_SCOPE_HINTS: Record<PlanScope, string> = {
  rebalance: "On the evening of the month’s last Trading Day, after yarn daily, to trade the next morning.",
  betweenRebalances: "On any Trading Day. Judges no Holding: it only repeats the sales still waiting, and fills the empty places.",
};

function MakePlan({ page: { dataDay, hasHoldings, warnings }, errors }: { page: LoaderData; errors: string[] }) {
  if (dataDay === null) {
    return (
      <p>
        The latest prices have no ranks, so no plan can be made. Run <code>yarn daily</code>.
      </p>
    );
  }
  return (
    <section>
      <h2>Make a plan</h2>
      <p>
        It will use the ranks and closes of <strong>{formatDay(dataDay)}</strong>, the latest there are.
      </p>
      <PlanWarnings warnings={warnings} />
      <Errors errors={errors} />
      <Form method="post" className={styles.entry}>
        <input type="hidden" name="intent" value="makePlan" />
        {hasHoldings ? (
          <fieldset>
            {PLAN_SCOPES.map((scope) => (
              <div key={scope}>
                <label className={styles.choice}>
                  <input type="radio" name="scope" value={scope} defaultChecked={scope === "rebalance"} /> {PLAN_SCOPE_LABELS[scope]}
                </label>
                <p className={styles.hint}>{PLAN_SCOPE_HINTS[scope]}</p>
              </div>
            ))}
          </fieldset>
        ) : (
          <>
            <input type="hidden" name="scope" value="rebalance" />
            <p className={styles.hint}>Nothing is held yet, so this is a first purchase. It can follow any Trading Day.</p>
          </>
        )}
        <button type="submit">Make a plan</button>
      </Form>
    </section>
  );
}

function SavedStrategyRules({ strategy: { effectiveFrom, backtestPath, rules } }: { strategy: LoaderData["strategies"][number] }) {
  return (
    <>
      <p>
        From {formatDay(effectiveFrom)}. <Link to={backtestPath}>Open its Backtest</Link>
      </p>
      <StrategyRules rules={rules} />
    </>
  );
}

function SetStrategy({ today, isFirst, errors }: { today: string; isFirst: boolean; errors: string[] }) {
  return (
    <details open={isFirst || errors.length > 0}>
      <summary>{isFirst ? "Set the Strategy" : "Change the Strategy"}</summary>
      <p className={styles.hint}>
        Every setting is saved, including the defaults the link leaves out. Its dates and seed are ignored. Past plans keep
        the rules they used.
      </p>
      <Errors errors={errors} />
      <Form method="post" className={styles.entry}>
        <input type="hidden" name="intent" value="setStrategy" />
        <label className={styles.link}>
          Backtest link
          <input type="text" name="link" required placeholder="http://localhost:5173/screens/sharpe-momentum/backtest?…" />
        </label>
        <label>
          Takes effect on
          <input type="date" name="effectiveFrom" required max={today} defaultValue={today} />
        </label>
        <button type="submit">Save the Strategy</button>
      </Form>
    </details>
  );
}

function Plans({ plans }: { plans: LoaderData["plans"] }) {
  return (
    <div className={tableStyles.scroll}>
      <table className={tableStyles.table}>
        <thead>
          <tr>
            <th>Data of</th>
            <th>For</th>
            <th className={tableStyles.num}>Sales</th>
            <th className={tableStyles.num}>Trims</th>
            <th className={tableStyles.num}>Purchases</th>
            <th>Made</th>
          </tr>
        </thead>
        <tbody>
          {[...plans].reverse().map((plan) => (
            <tr key={plan.id} className={styles.row}>
              <td>
                <Link to={`/portfolio/plans/${plan.id}`}>{formatDay(plan.dataDay)}</Link>
              </td>
              <td>{plan.label}</td>
              <td className={tableStyles.num}>{plan.saleCount}</td>
              <td className={tableStyles.num}>{plan.trimCount}</td>
              <td className={tableStyles.num}>{plan.purchaseCount}</td>
              <td>{plan.madeText}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
