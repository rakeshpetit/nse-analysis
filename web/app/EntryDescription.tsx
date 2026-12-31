import { formatQuantity } from "./format";
import { formatPaise, formatPriceTenThousandths, tradeValuePaise } from "./money";
import { SEPARATE_CHARGES, splitDayCharges, totalPaise, type EntryContent } from "./portfolio";
import styles from "./EntryDescription.module.css";

export function EntryDescription({ content }: { content: EntryContent }) {
  switch (content.kind) {
    case "cash":
      return content.direction === "added" ? "Cash added" : "Cash taken out";
    case "charge": {
      const { label } = SEPARATE_CHARGES.find((c) => c.type === content.chargeType)!;
      return content.security ? `${label}, ${content.security.symbol}` : label;
    }
    case "trades": {
      const split = splitDayCharges(content.trades, content.charges);
      return (
        <ul className={styles.trades}>
          {content.trades.map((t, i) => (
            <li key={i}>
              {t.side === "buy" ? "Bought" : "Sold"} {formatQuantity(t.quantity)} {t.symbol} at{" "}
              {formatPriceTenThousandths(t.priceTenThousandths)}
              <span className={styles.tradeValue}>
                {formatPaise(tradeValuePaise(t.quantity, t.priceTenThousandths))}, charges {formatPaise(totalPaise(split[i]!))}
              </span>
            </li>
          ))}
        </ul>
      );
    }
  }
}
