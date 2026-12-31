import { Link } from "react-router";
import { corporateActions, getDb } from "../data.server";
import { formatDay, formatQuantity } from "../format";
import { Measure } from "../Measure";
import { formatPaise } from "../money";
import { withPortfolio } from "../portfolioAccess.server";
import { ownedSecurityIds } from "../portfolioPerformance";
import { OUTSIDE_SHARES_NOTE, realisedGains, symbolsWithUncheckedGains, type FinancialYearGains } from "../realisedGains";
import type { Route } from "./+types/portfolio-gains";
import styles from "./portfolio.module.css";
import tableStyles from "./table.module.css";

export function loader() {
  return withPortfolio(async (portfolio) => {
    const contents = portfolio.entries().map((e) => e.content);
    const actions = await corporateActions(getDb(), ownedSecurityIds(contents));
    return { years: realisedGains(contents), symbolsToCheck: symbolsWithUncheckedGains(contents, actions) };
  });
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData ? "Realised gains · Portfolio" : "Not Found" }];
}

export default function PortfolioGainsPage({ loaderData: { years, symbolsToCheck } }: Route.ComponentProps) {
  return (
    <main className="page wide">
      <p>
        <Link to="/portfolio">← Portfolio</Link>
      </p>
      <h1>Realised gains</h1>
      <p className={styles.warning}>{OUTSIDE_SHARES_NOTE}</p>
      {symbolsToCheck.length > 0 && (
        <p className={styles.warning} role="alert">
          The gains of {symbolsToCheck.join(", ")} can be wrong, because a Corporate Action from before a sale isn’t recorded or
          needs its quantity checked. <Link to="/portfolio">Deal with it on the Portfolio page</Link>.
        </p>
      )}
      {years.length === 0 ? (
        <p>Nothing has been sold yet.</p>
      ) : (
        <p>
          <a href="/portfolio/gains.csv" download>
            Export as CSV
          </a>
        </p>
      )}
      {years.map((year) => (
        <FinancialYear key={year.financialYear} year={year} />
      ))}
      <h2>How they are worked out</h2>
      <p>These can differ from the profit on the Portfolio page, because tax counts some things differently:</p>
      <ul>
        <li>Securities transaction tax isn’t deducted. The other charges on a contract note are.</li>
        <li>
          Bonus shares cost nothing and have their own purchase date: the allotment date in their entry, or the ex-date if it has
          none. The profit spreads the cost of the old shares over them.
        </li>
      </ul>
      <p>The rest of the rules:</p>
      <ul>
        <li>
          A gain is long-term when the shares were held for more than 12 months. Selling on the same date a year later is still
          short-term.
        </li>
        <li>A sale uses the oldest shares first, and has a row for each purchase they came from.</li>
        <li>Shares from a split, consolidation or demerger count as bought when the old ones were.</li>
        <li>
          DP charges and account fees aren’t deducted. The law allows only costs “wholly and exclusively in connection with” a
          sale, and no official source was found that says whether a DP charge is one.
        </li>
        <li>
          Shares bought and sold on the same day without delivery are treated differently for tax, as business income. They aren’t
          picked out here.
        </li>
        <li>Cash for a fraction of a share, and dividends, aren’t included.</li>
        <li>The tax itself isn’t worked out.</li>
      </ul>
    </main>
  );
}

function FinancialYear({ year: { financialYear, gains, shortTermPaise, longTermPaise } }: { year: FinancialYearGains }) {
  return (
    <section>
      <h2>{financialYear}</h2>
      <dl className={styles.measures}>
        <Measure label="Short-term gains">{formatPaise(shortTermPaise)}</Measure>
        <Measure label="Long-term gains">{formatPaise(longTermPaise)}</Measure>
      </dl>
      <div className={tableStyles.scroll}>
        <table className={tableStyles.table}>
          <thead>
            <tr>
              <th>Symbol</th>
              <th>Bought on</th>
              <th>Sold on</th>
              {["Quantity", "Received", "Cost", "Short-term gain", "Long-term gain"].map((heading) => (
                <th key={heading} className={tableStyles.num}>
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {gains.map((g, i) => (
              <tr key={i} className={styles.row}>
                <td>{g.symbol}</td>
                <td>{formatDay(g.boughtOn)}</td>
                <td>{formatDay(g.soldOn)}</td>
                <td className={tableStyles.num}>{formatQuantity(g.quantity)}</td>
                <td className={tableStyles.num}>{formatPaise(g.receivedPaise)}</td>
                <td className={tableStyles.num}>{formatPaise(g.costPaise)}</td>
                <td className={tableStyles.num}>{g.term === "short" ? formatPaise(g.gainPaise) : "–"}</td>
                <td className={tableStyles.num}>{g.term === "long" ? formatPaise(g.gainPaise) : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
