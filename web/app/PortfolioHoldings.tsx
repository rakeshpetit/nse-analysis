import { Link } from "react-router";
import { Change } from "./Change";
import { formatDay, formatPercent, formatPrice, formatQuantity } from "./format";
import { formatPaise, formatPriceTenThousandths } from "./money";
import type { PricedHolding, Sale } from "./portfolioPerformance";
import styles from "./routes/portfolio.module.css";
import tableStyles from "./routes/table.module.css";

interface PortfolioHoldingsProps {
  held: PricedHolding[];
  sold: Sale[];
  priceDate: string | null;
}

export function PortfolioHoldings({ held, sold, priceDate }: PortfolioHoldingsProps) {
  return (
    <>
      {held.length > 0 && (
        <>
          <h2>Holdings</h2>
          <div className={tableStyles.scroll}>
            <table className={tableStyles.table}>
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Name</th>
                  <NumericHeadings
                    headings={["Quantity", "Average cost", "Close", "Value", "Gain", "Gain %", "Share of Portfolio"]}
                  />
                </tr>
              </thead>
              <tbody>
                {held.map((h) => (
                  <tr key={h.securityId} className={tableStyles.row}>
                    <td>
                      <CompanyLink symbol={h.symbol} isInDatabase={h.isInDatabase} />
                    </td>
                    <td>{h.name}</td>
                    <td className={tableStyles.num}>{formatQuantity(h.quantity)}</td>
                    <td className={tableStyles.num}>{formatPrice(h.costPaise / h.quantity / 100)}</td>
                    <td className={tableStyles.num}>
                      {h.lastClose === null ? "none found" : formatPrice(h.lastClose.close)}
                      {h.lastClose && h.isStale && ` on ${formatDay(h.lastClose.date)}`}
                    </td>
                    <td className={tableStyles.num}>
                      {formatPaise(h.valuePaise)}
                      {h.lastClose === null && " at cost"}
                    </td>
                    <td className={tableStyles.num}>{h.gainPaise === null ? "–" : formatPaise(h.gainPaise)}</td>
                    <td className={tableStyles.num}>
                      <Change pct={h.gainPct} />
                    </td>
                    <td className={tableStyles.num}>{h.sharePct === null ? "–" : formatPercent(h.sharePct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={styles.hint}>
            {priceDate !== null && `Closes are from ${formatDay(priceDate)} unless a date is shown. `}
            Average cost includes the charges paid to buy.
          </p>
        </>
      )}
      {sold.length > 0 && (
        <>
          <h2>Sold</h2>
          <div className={tableStyles.scroll}>
            <table className={tableStyles.table}>
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Sold on</th>
                  <NumericHeadings headings={["Quantity", "Sold at", "Cost", "Received", "Gain", "Gain %"]} />
                </tr>
              </thead>
              <tbody>
                {sold.map((s, i) => (
                  <tr key={i} className={tableStyles.row}>
                    <td>
                      <CompanyLink symbol={s.symbol} isInDatabase={s.isInDatabase} />
                    </td>
                    <td>{formatDay(s.date)}</td>
                    <td className={tableStyles.num}>{formatQuantity(s.quantity)}</td>
                    <td className={tableStyles.num}>{formatPriceTenThousandths(s.priceTenThousandths)}</td>
                    <td className={tableStyles.num}>{formatPaise(s.costPaise)}</td>
                    <td className={tableStyles.num}>{formatPaise(s.receivedPaise)}</td>
                    <td className={tableStyles.num}>{formatPaise(s.gainPaise)}</td>
                    <td className={tableStyles.num}>
                      <Change pct={s.gainPct} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={styles.hint}>
            A sale uses the oldest shares first. Its gain is after the charges on both days, before capital gains tax. DP
            charges and account fees are counted only in the total profit.
          </p>
        </>
      )}
    </>
  );
}

function NumericHeadings({ headings }: { headings: string[] }) {
  return headings.map((heading) => (
    <th key={heading} className={tableStyles.num}>
      {heading}
    </th>
  ));
}

/** A Security the database doesn't have has no company page. */
function CompanyLink({ symbol, isInDatabase }: { symbol: string; isInDatabase: boolean }) {
  if (!isInDatabase) return symbol;
  return (
    <Link to={`/companies/${encodeURIComponent(symbol)}`} className={tableStyles.link}>
      {symbol}
    </Link>
  );
}
