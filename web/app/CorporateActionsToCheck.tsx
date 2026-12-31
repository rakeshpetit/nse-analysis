import { Form, Link } from "react-router";
import { formatDay, formatQuantity } from "./format";
import type { PendingAction } from "./pendingActions";
import { corporateActionLabel } from "./portfolio";
import styles from "./routes/portfolio.module.css";

export function CorporateActionsToCheck({ actions }: { actions: PendingAction[] }) {
  if (actions.length === 0) return null;
  return (
    <section className={styles.warning}>
      <h2 className={styles.warningHeading}>Corporate Actions to check</h2>
      <p className={styles.hint}>
        Nothing changes until you record it, so until then the quantity, value and gain shown for these Securities can be wrong.
      </p>
      <ul className={styles.pending}>
        {actions.map((action) => (
          <li key={`${action.securityId} ${action.exDate} ${action.type}`}>
            <ActionText action={action} />
            <div className={styles.pendingChoices}>
              {action.waitsFor ? (
                <span className={styles.aside}>
                  Deal with the {corporateActionLabel(action.waitsFor.type).toLowerCase()} of {formatDay(action.waitsFor.exDate)} first
                </span>
              ) : (
                <RecordLink action={action} />
              )}
              <Form method="post" action="/portfolio/entries/new?kind=dismissedAction">
                <input type="hidden" name="date" value={action.exDate} />
                <input type="hidden" name="symbol" value={action.symbol} />
                <input type="hidden" name="actionType" value={action.type} />
                <button type="submit">Dismiss</button>
              </Form>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ActionText({ action: { symbol, exDate, type, description, held, suggestion, waitsFor } }: { action: PendingAction }) {
  const what = `${description}, ex-date ${formatDay(exDate)}`;
  if (suggestion) {
    if (waitsFor) return <>{symbol}: {what}</>;
    return (
      <>
        <strong>
          {formatQuantity(held)} {symbol} become {formatQuantity(suggestion.quantityAfter)}
        </strong>
        : {what}.{suggestion.hasFraction && " You may have been paid cash for a fraction of a share."}
      </>
    );
  }
  return (
    <>
      <strong>{symbol}</strong>: {what}.{" "}
      {type === "demerger"
        ? "Part of the cost moves to the shares you received in the new company, or in each of them."
        : "If you paid for new shares, enter them as a purchase, and the money you paid as cash added. Then dismiss this."}
    </>
  );
}

function RecordLink({ action: { type, symbol, exDate, held, suggestion } }: { action: PendingAction }) {
  const link = (params: Record<string, string>) => `/portfolio/entries/new?${new URLSearchParams(params)}`;
  if (suggestion) {
    const params = {
      kind: "shareChange",
      date: exDate,
      symbol,
      changeType: type,
      quantityAfter: String(suggestion.quantityAfter),
      shownHeld: String(held),
    };
    return <Link to={link(params)}>Confirm or correct</Link>;
  }
  if (type === "demerger") return <Link to={link({ kind: "demerger", date: exDate, symbol })}>Enter the shares received</Link>;
  return <Link to={link({ kind: "trades" })}>Enter a purchase</Link>;
}
