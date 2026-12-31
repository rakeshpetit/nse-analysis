import { Link } from "react-router";
import { getDb, topSecurities } from "../data.server";
import { changeDirection, formatChange, formatCrore, formatPrice } from "../format";
import { portfolioPath } from "../portfolioFile.server";
import type { Route } from "./+types/home";
import styles from "./table.module.css";

export async function loader() {
  return { ...(await topSecurities(getDb())), hasPortfolio: portfolioPath() !== null };
}

export function meta() {
  return [{ title: "Top 30 Securities" }];
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { tradeDate, securities, hasPortfolio } = loaderData;

  return (
    <main className="page">
      <h1>Top 30 Securities</h1>
      <p>
        <Link to="/screens">Screens</Link> · <Link to="/market-health">Market Health</Link>
        {hasPortfolio && (
          <>
            {" · "}
            <Link to="/portfolio">Portfolio</Link>
          </>
        )}
      </p>
      {securities.length === 0 ? (
        <p>
          No Issue Size data yet. Run <code>yarn fetch</code> and <code>yarn build</code>
        </p>
      ) : (
        <>
          <p className={styles.asOf}>By Market Cap on {tradeDate}</p>
          <table className={styles.table}>
            <thead>
              <tr>
                <th className={styles.num}>#</th>
                <th>Symbol</th>
                <th>Name</th>
                <th className={styles.num}>Market Cap</th>
                <th className={styles.num}>Close</th>
                <th className={styles.num}>1-day change</th>
              </tr>
            </thead>
            <tbody>
              {securities.map((s) => (
                <tr key={s.symbol} className={styles.row}>
                  <td className={styles.num}>{s.rank}</td>
                  <td>
                    {/* The link's ::after covers the whole row, so the whole row is clickable. */}
                    <Link to={`/companies/${encodeURIComponent(s.symbol)}`} className={styles.link}>
                      {s.symbol}
                    </Link>
                  </td>
                  <td>{s.name}</td>
                  <td className={styles.num}>{formatCrore(s.marketCapCr)}</td>
                  <td className={styles.num}>{formatPrice(s.close)}</td>
                  <td className={`${styles.num} ${styles[changeDirection(s.changePct)]}`}>
                    {formatChange(s.changePct)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </main>
  );
}
