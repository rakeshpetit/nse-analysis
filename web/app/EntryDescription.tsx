import { formatQuantity } from "./format";
import { formatPaise, formatPriceTenThousandths, tradeValuePaise } from "./money";
import { entryLabel, entryPaidToBankPaise, splitDayCharges, totalPaise, TRADE_SIDE_LABELS, type EntryContent } from "./portfolio";
import styles from "./EntryDescription.module.css";

export function EntryDescription({ content }: { content: EntryContent }) {
  switch (content.kind) {
    case "cash":
      return entryLabel(content);
    case "charge":
      return content.security ? `${entryLabel(content)}, ${content.security.symbol}` : entryLabel(content);
    case "dividend":
    case "shareChange":
    case "demerger":
    case "dismissedAction": {
      const paidPaise = entryPaidToBankPaise(content);
      return (
        <>
          {entryLabel(content)}, {content.security.symbol}
          {paidPaise > 0 && <span className={styles.detail}>{formatPaise(paidPaise)} paid to your bank</span>}
        </>
      );
    }
    case "trades": {
      const split = splitDayCharges(content.trades, content.charges);
      return (
        <ul className={styles.trades}>
          {content.trades.map((t, i) => (
            <li key={i}>
              {TRADE_SIDE_LABELS[t.side]} {formatQuantity(t.quantity)} {t.symbol} at{" "}
              {formatPriceTenThousandths(t.priceTenThousandths)}
              <span className={styles.detail}>
                {formatPaise(tradeValuePaise(t.quantity, t.priceTenThousandths))}, charges {formatPaise(totalPaise(split[i]!))}
              </span>
            </li>
          ))}
        </ul>
      );
    }
  }
}
