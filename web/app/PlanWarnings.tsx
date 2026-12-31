import { Link } from "react-router";
import { formatDay } from "./format";
import type { PlanScope, PlanWarning, RebalancePlan } from "./rebalancePlan";
import styles from "./routes/portfolio.module.css";

export const PLAN_SCOPE_LABELS: Record<PlanScope, string> = {
  rebalance: "Monthly Rebalance",
  betweenRebalances: "Empty places, between Rebalances",
};

export const planLabel = ({ isFirstPurchase, scope }: Pick<RebalancePlan, "isFirstPurchase" | "scope">) =>
  isFirstPurchase ? "First purchase" : PLAN_SCOPE_LABELS[scope];

export function PlanWarnings({ warnings }: { warnings: PlanWarning[] }) {
  return warnings.map((warning) => (
    <p key={warning.kind} className={styles.warning} role="alert">
      <WarningText warning={warning} />
    </p>
  ));
}

function WarningText({ warning }: { warning: PlanWarning }) {
  switch (warning.kind) {
    case "dataMayBeLate":
      return (
        <>
          There are no prices for {formatDay(warning.expectedDay)}. If that was a Trading Day and not a holiday, run{" "}
          <code>yarn daily</code> first.
        </>
      );
    case "monthNotOver":
      return (
        <>
          The month has weekdays after the day of this data. A Rebalance uses the month’s last Trading Day, so only go on if
          the rest are holidays.
        </>
      );
    case "actionsToCheck":
      return (
        <>
          A Corporate Action of {warning.symbols.join(", ")} isn’t recorded, so the quantity held can be wrong.{" "}
          <Link to="/portfolio">Deal with it on the Portfolio page</Link> first.
        </>
      );
    case "cashBelowZero":
      return <>Cash is below zero. Choose what to sell to cover it, or check the entries.</>;
  }
}
